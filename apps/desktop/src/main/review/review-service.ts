import { randomUUID } from "node:crypto";
import type { EvaluatedFolderPlan, ReviewInput, ReviewPreview, ReviewRecord } from "../../shared/contracts";
import type { ReviewStore } from "./review-store";
const TTL=5*60*1000,MAX_PREVIEWS=200;
type Build=(jobId:string,projectId:string,folder?:string)=>Promise<EvaluatedFolderPlan>;
type Pending={plan:EvaluatedFolderPlan;folder?:string;expires:number};
function comparable(p:EvaluatedFolderPlan):string{
  // Bind all decision-relevant facts, but ignore newly generated preview identity and time.
  const {id,createdAt,...facts}=p;
  void id;void createdAt;return JSON.stringify(facts);
}
export class ReviewService{
  private readonly pending=new Map<string,Pending>();
  private readonly inFlight=new Set<string>();
  constructor(private readonly store:ReviewStore,private readonly build:Build,private readonly roots:()=>Set<string>,private readonly registeredFolders:(id:string,revision:number)=>string[],private readonly clock=()=>Date.now()){}
  private permitted(p:EvaluatedFolderPlan):boolean{const roots=this.roots();return roots.has(p.sourceRootId)&&roots.has(p.workspaceRootId);}
  async preview(jobId:string,projectId:string,folder?:string):Promise<ReviewPreview>{
    if(typeof jobId!=="string"||jobId.length!==36||typeof projectId!=="string"||projectId.length!==36||
      folder!==undefined&&(typeof folder!=="string"||folder.length>240))throw new Error("Invalid preview input");
    const plan=await this.build(jobId,projectId,folder);
    if(!this.permitted(plan))throw new Error("Review permission unavailable");
    for(const [id,p] of this.pending)if(p.expires<=this.clock())this.pending.delete(id);
    if(this.pending.size>=MAX_PREVIEWS)this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(plan.id,{plan:structuredClone(plan),folder,expires:this.clock()+TTL});
    const registered=this.registeredFolders(plan.projectId,plan.projectRevision);
    return {...plan,hints:this.store.hints(plan).filter(h=>registered.includes(h.folder))};
  }
  async submit(input:unknown):Promise<ReviewRecord>{
    if(!input||typeof input!=="object")throw new Error("Invalid review");
    const r=input as ReviewInput;
    if(typeof r.planId!=="string"||!["approve","reject"].includes(r.action)||typeof r.remember!=="boolean"||r.remember&&r.action!=="approve")throw new Error("Invalid review");
    const pending=this.pending.get(r.planId);
    if(!pending||pending.expires<=this.clock()||this.inFlight.has(r.planId))throw new Error("Preview expired or already used; generate a new preview");
    this.inFlight.add(r.planId);
    try{
      const p=pending.plan;
      const fresh=await this.build(p.jobId,p.projectId,pending.folder);
      if(pending.expires<=this.clock()||!this.permitted(fresh)||comparable(p)!==comparable(fresh))throw new Error("Plan changed; review a fresh preview");
      if(r.action==="approve"&&!fresh.policy.approvalRequired)throw new Error("Held or blocked plans cannot be approved");
      const folder=fresh.relativeDestination.split("/").slice(1,-1).join("/");
      if(r.remember&&!this.registeredFolders(fresh.projectId,fresh.projectRevision).includes(folder))throw new Error("Only registered folders can be remembered");
      const record:ReviewRecord={id:randomUUID(),planId:p.id,decidedAt:new Date(this.clock()).toISOString(),action:r.action,remember:r.remember,jobId:p.jobId,
        sourceRootId:p.sourceRootId,sourceSha256:p.sourceSha256,classificationAt:p.classificationAt,projectId:p.projectId,projectName:p.projectName,
        projectRevision:p.projectRevision,workspaceRootId:p.workspaceRootId,documentCategory:p.documentCategory,relativeDestination:p.relativeDestination,folder,
        disposition:p.policy.disposition,policyVersion:p.policy.policyVersion,executionAllowed:false};
      this.store.add(record);return record;
    }finally{this.pending.delete(r.planId);this.inFlight.delete(r.planId);}
  }
  list():ReviewRecord[]{return this.store.list(this.roots());}
  forget(id:unknown):void{if(typeof id!=="string"||id.length!==36)throw new Error("Invalid review ID");this.store.remove(id,this.roots());}
  revoke(rootId:string):void{for(const [id,p] of this.pending)if(p.plan.sourceRootId===rootId||p.plan.workspaceRootId===rootId)this.pending.delete(id);this.store.removeRoot(rootId);}
}
