import type { RootRole, RuntimeSnapshot, IntakeSnapshot, ParsedDocument } from "../../shared/contracts";
import type { RootStore } from "./root-store";
import type { IntakeQueue } from "../intake/queue";
import { IntakeWatcher } from "../intake/watcher";
import { HashRunner } from "../intake/hash-runner";
import { DocumentRunner } from "../documents/document-runner";
import type { DocumentStore } from "../documents/document-store";
import type { SearchIndex } from "../search/search-index";
import { SearchRunner } from "../search/search-runner";
import { matchProjects } from "../search/project-matcher";
import { fingerprintFile } from "../intake/fingerprint";
import type { ClassificationStore } from "../classification/classification-store";
import { buildFolderPlan } from "../planning/folder-planner";
import type { EvaluatedFolderPlan } from "../../shared/contracts";
import { evaluatePlanPolicy } from "../policy/plan-policy";
import type { ProjectView, ProjectCandidate, SearchResponse } from "../../shared/contracts";

export class AgentRuntime {
  private running = false;
  private readonly watcher?: IntakeWatcher;
  private readonly hasher?: HashRunner;
  private readonly reader?: DocumentRunner;
  private readonly searcher?: SearchRunner;
  constructor(private readonly store: RootStore, private readonly backgroundSupported: boolean,
    private readonly queue?: IntakeQueue, private readonly documents?: DocumentStore,
    private readonly searchIndex?: SearchIndex, private readonly projectList:()=>ProjectView[] = () => [],
    private readonly classifications?: ClassificationStore) {
    if (queue) {
      this.watcher = new IntakeWatcher(queue, () => store.list(), () => this.stop(), id => store.isAvailable(id));
      this.hasher = new HashRunner(queue, () => store.list(), id => store.isAvailable(id), () => this.stop());
      if (documents) this.reader = new DocumentRunner(queue, documents, () => store.list(), id => store.isAvailable(id), () => this.stop());
      if (documents && searchIndex) this.searcher = new SearchRunner(queue, documents, searchIndex, () => store.list(), id => store.isAvailable(id));
    }
  }
  private stop(): void { this.running = false; this.watcher?.stop(); this.hasher?.stop(); this.reader?.stop(); this.searcher?.stop(); }
  snapshot(): RuntimeSnapshot {
    const roots = this.store.list();
    if (this.store.configError || roots.length === 0 || roots.some(r => !r.available) || this.queue?.configError) this.stop();
    return {
      state: this.running ? "running" : "stopped", roots,
      keepRunningOnClose: this.backgroundSupported && this.store.keepRunningOnClose,
      backgroundSupported: this.backgroundSupported, configError: this.store.configError
    };
  }
  intake(): IntakeSnapshot {
    const state = this.snapshot();
    const ids = new Set(state.roots.filter(r => r.role === "inbox").map(r => r.id));
    const jobs = this.queue?.list(ids) ?? [];
    const availableIds = new Set(state.roots.filter(r => r.role === "inbox" && r.available).map(r => r.id));
    const active = jobs.filter(j => j.state === "queued" && availableIds.has(j.rootId));
    const hashes = new Map<string, number>();
    for (const j of active) if (j.fingerprint?.state === "hashed") {
      const hash = j.fingerprint.sha256; hashes.set(hash, (hashes.get(hash) ?? 0) + 1);
    }
    return {
      running: state.state === "running",
      inboxCount: ids.size,
      lastScanAt: this.watcher?.lastScanAt ?? null,
      error: this.queue?.configError ? "Invalid intake configuration" : this.watcher?.error ?? this.hasher?.error ?? this.reader?.error ?? this.searcher?.error ?? null,
      queued: jobs.filter(j => j.state === "queued").length,
      missing: jobs.filter(j => j.state === "missing").length,
      superseded: jobs.filter(j => j.state === "superseded").length,
      parsed: active.filter(j => j.document?.state === "ok").length,
      parsePartial: active.filter(j => j.document?.state === "partial").length,
      parseFailed: active.filter(j => j.document?.state === "error" || j.document?.state === "encrypted").length,
      parseUnsupported: active.filter(j => j.document?.state === "unsupported").length,
      hashed: active.filter(j => j.fingerprint?.state === "hashed").length,
      hashFailed: active.filter(j => j.fingerprint?.state === "failed").length,
      duplicateGroups: [...hashes.values()].filter(n => n > 1).length,
      duplicateFiles: [...hashes.values()].filter(n => n > 1).reduce((sum,n) => sum+n,0),
      jobs: jobs.slice(-200).reverse().map(j => {
        const classification = j.state === "queued" && availableIds.has(j.rootId) && j.document && j.fingerprint?.state === "hashed"
          ? this.classifications?.get(j.id,j.rootId,j.fingerprint.sha256) : undefined;
        return {
          ...j, ...(classification ? {classification} : {}),
          duplicateCount: j.state === "queued" && availableIds.has(j.rootId) && j.fingerprint?.state === "hashed" ? (hashes.get(j.fingerprint.sha256) ?? 1) - 1 : 0
        };
      })
    };
  }
  document(id: string): ParsedDocument {
    const roots = this.store.list().filter(r => r.available && r.role === "inbox");
    const job = this.queue?.list(new Set(roots.map(r => r.id))).find(j => j.id === id && j.state === "queued");
    if (!job?.document || !this.documents || !this.store.isAvailable(job.rootId)) throw new Error("Document unavailable");
    return this.documents.read(job.id, job.document);
  }
  async classificationContext(id:string):Promise<{job:import("../../shared/contracts").IntakeJob;document:ParsedDocument;projects:ProjectView[]}>{
    if(!this.queue||!this.documents)throw new Error("Document intake is unavailable");
    const roots=this.store.list().filter(r=>r.available&&r.role==="inbox");
    const rootIds=new Set(roots.map(r=>r.id));
    const job=this.queue.list(rootIds).find(j=>j.id===id&&j.state==="queued");
    if(!job||job.fingerprint?.state!=="hashed"||!job.document||job.document.sha256!==job.fingerprint.sha256)
      throw new Error("Document is not fully fingerprinted and parsed yet.");
    if((job.document.state!=="ok"&&job.document.state!=="partial")||job.document.chars<=0)
      throw new Error("Only readable documents with extracted text can be classified.");
    const root=roots.find(r=>r.id===job.rootId);if(!root)throw new Error("Inbox permission is unavailable.");
    const allowed=()=>this.store.isAvailable(root.id)&&this.queue!.isCurrent(job.id,job.signature);
    const actualHash=await fingerprintFile(job,root,allowed);
    if(actualHash!==job.fingerprint.sha256)throw new Error("Source file changed since extraction; wait for the Inbox scan to refresh it.");
    const document=this.documents.read(job.id,job.document);
    if(!allowed())throw new Error("Document changed or its Inbox permission was revoked.");
    return {job,document,projects:this.projectList().filter(p=>!p.archived&&p.workspaceAvailable)};
  }
  async previewFolderPlan(jobId:string,projectId:string,folder?:string):Promise<EvaluatedFolderPlan>{
    if(this.store.configError||this.queue?.configError||!this.classifications)throw new Error("Planning unavailable");
    const {job,document,projects}=await this.classificationContext(jobId);
    if(job.fingerprint?.state!=="hashed"||!this.store.isAvailable(job.rootId)||!this.queue?.isCurrent(job.id,job.signature))throw new Error("Source unavailable");
    const classification=this.classifications.get(job.id,job.rootId,job.fingerprint.sha256);
    if(!classification)throw new Error("Classify the current document first");
    const project=projects.find(p=>p.id===projectId);
    if(!project)throw new Error("Choose an available registered project");
    const root=this.store.list().find(r=>r.id===project.rootId&&r.role==="workspace"&&r.available);
    if(!root||!this.store.isAvailable(root.id))throw new Error("Workspace unavailable");
    const plan=buildFolderPlan(job,classification,project,root,folder);
    const availableInboxIds=new Set(this.store.list().filter(r=>r.available&&r.role==="inbox").map(r=>r.id));
    const sourceHash=job.fingerprint.sha256;
    const duplicateCount=this.queue.list(availableInboxIds).filter(j=>j.id!==job.id&&j.state==="queued"&&j.fingerprint?.state==="hashed"&&j.fingerprint.sha256===sourceHash).length;
    return {...plan,documentCategory:classification.documentType,policy:evaluatePlanPolicy(plan,job,classification,document,project,projects,duplicateCount)};
  }
  search(query:string,limit=20):SearchResponse {
    if(typeof query!=="string"||query.length>200)throw new Error("Search query must be 200 characters or fewer");
    if(!Number.isInteger(limit)||limit<1||limit>30)throw new Error("Search result limit must be between 1 and 30");
    if(!this.searchIndex||!this.queue||!this.documents)throw new Error("Search index unavailable");
    const roots=this.store.list().filter(r=>r.available&&r.role==="inbox");
    const rootIds=new Set(roots.map(r=>r.id));
    const jobs=this.queue.list(rootIds).filter(j=>j.state==="queued"&&j.fingerprint?.state==="hashed"&&
      j.document&&j.document.sha256===j.fingerprint.sha256&&(j.document.state==="ok"||j.document.state==="partial")&&j.document.chars>0);
    const allowed=new Map(jobs.flatMap(j=>j.fingerprint?.state==="hashed"?[[j.id,{rootId:j.rootId,sha256:j.fingerprint.sha256}] as const]:[]));
    const byId=new Map(jobs.map(j=>[j.id,j]));
    const hits=this.searchIndex.search(query,allowed,limit);
    const projects=this.projectList().filter(p=>p.workspaceAvailable&&!p.archived);
    const results=hits.flatMap(hit=>{
      const job=byId.get(hit.jobId);if(!job||!job.document)return [];
      let projectCandidates:ProjectCandidate[]=[];
      try{projectCandidates=matchProjects(job.name,this.documents!.read(job.id,job.document),projects);}catch{projectCandidates=[];}
      return [{...hit,projectCandidates}];
    });
    const stats=this.searchIndex.stats();
    return {query:query.trim(),results,...stats,indexing:this.searcher?.running??false,error:this.searcher?.error??null};
  }
  grant(path: string, role: RootRole): RuntimeSnapshot {
    this.stop(); this.store.grant(path, role);
    return this.snapshot();
  }
  revoke(id: string): RuntimeSnapshot {
    this.stop();
    const jobs = this.queue?.list(new Set([id])) ?? [];
    this.store.revoke(id);
    this.queue?.revoke(id);
    for (const job of jobs) this.documents?.remove(job.id);
    this.searchIndex?.removeRoot(id);
    this.classifications?.removeRoot(id);
    return this.snapshot();
  }
  setRunning(value: boolean): RuntimeSnapshot {
    if (!value) { this.stop(); return this.snapshot(); }
    const state = this.snapshot();
    if (state.configError || state.roots.length === 0 || state.roots.some(r => !r.available) || this.queue?.configError)
      throw new Error("Valid grants and intact local configuration are required");
    if (this.watcher && !state.roots.some(r => r.role === "inbox")) throw new Error("Choose at least one inbox");
    this.running = true;
    try { this.watcher?.start(); } catch (error) { this.stop(); throw error; }
    if (this.watcher?.error) { this.stop(); throw new Error(this.watcher.error); }
    this.hasher?.start();
    this.reader?.start();
    this.searcher?.start();
    return this.snapshot();
  }
  setKeepRunning(value: boolean): RuntimeSnapshot {
    if (value && !this.backgroundSupported) throw new Error("Background mode is not supported on this platform");
    this.store.setKeepRunning(value);
    return this.snapshot();
  }
}
