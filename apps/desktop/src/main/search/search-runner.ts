import type { RootView } from "../../shared/contracts";
import type { IntakeQueue } from "../intake/queue";
import type { DocumentStore } from "../documents/document-store";
import { MAX_INDEXED_DOCUMENTS, SearchIndex } from "./search-index";

export class SearchRunner{
  private enabled=false;
  private busy=false;
  private timer:ReturnType<typeof setInterval>|undefined;
  private failed=new Set<string>();
  error:string|null=null;
  constructor(private readonly queue:IntakeQueue,private readonly documents:DocumentStore,
    private readonly index:SearchIndex,private readonly roots:()=>RootView[],
    private readonly validate:(id:string)=>boolean){}
  get running():boolean{return this.enabled;}
  start():void{
    if(this.enabled)return;this.enabled=true;this.error=null;this.failed.clear();
    this.timer=setInterval(()=>this.tick(),2000);this.tick();
  }
  stop():void{this.enabled=false;if(this.timer)clearInterval(this.timer);this.timer=undefined;}
  tick():void{
    if(!this.enabled||this.busy)return;this.busy=true;
    try{
      const roots=this.roots().filter(r=>r.available&&r.role==="inbox");
      const rootIds=new Set(roots.map(r=>r.id));
      const candidates=this.queue.list(rootIds).filter(j=>j.state==="queued"&&j.fingerprint?.state==="hashed"&&
        j.document&&j.document.chars>0&&(j.document.state==="ok"||j.document.state==="partial"))
        .sort((a,b)=>b.detectedAt.localeCompare(a.detectedAt)).slice(0,MAX_INDEXED_DOCUMENTS);
      const keep=new Map(candidates.flatMap(j=>j.document&&j.fingerprint?.state==="hashed"?
        [[j.id,{rootId:j.rootId,sha256:j.fingerprint.sha256,parserVersion:j.document.parserVersion}] as const]:[]));
      this.index.prune(keep);
      const job=candidates.find(j=>!this.failed.has(j.id)&&j.document&&!this.index.isCurrent(j.id,j.document));
      if(!job||!job.document||job.fingerprint?.state!=="hashed")return;
      const root=roots.find(r=>r.id===job.rootId);
      if(!root||!this.validate(root.id)||!this.queue.isCurrent(job.id,job.signature))return;
      try{
        const parsed=this.documents.read(job.id,job.document);
        if(!this.enabled||!this.validate(root.id)||!this.queue.isCurrent(job.id,job.signature))return;
        this.index.indexDocument(job,parsed);
        this.error=null;
      }catch{
        this.failed.add(job.id);
        try{this.index.removeJob(job.id);}catch{this.error="Search index unavailable";this.stop();}
      }
    }catch{
      this.error="Search index unavailable";this.stop();
    }finally{this.busy=false;}
  }
}
