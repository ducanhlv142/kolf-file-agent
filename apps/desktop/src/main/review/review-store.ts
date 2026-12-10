import { randomUUID } from "node:crypto";
import { closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,rmSync,statSync,writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { EvaluatedFolderPlan, ReviewRecord, ReviewHint } from "../../shared/contracts";
import { folders } from "../projects/project-policy";
const LIMIT=5000,MAX_BYTES=8*1024*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const categories=["contract","report","drawing","invoice","meeting_minutes","technical_specification","correspondence","presentation","spreadsheet","source_code","manual","other","unknown"];
function valid(value:unknown):value is ReviewRecord{
  if(!value||typeof value!=="object")return false;
  const r=value as ReviewRecord;
  if(![r.id,r.planId,r.jobId,r.sourceRootId,r.projectId,r.workspaceRootId].every(x=>typeof x==="string"&&uuid.test(x))||
    !/^[a-f0-9]{64}$/.test(r.sourceSha256)||!Number.isFinite(Date.parse(r.decidedAt))||!Number.isFinite(Date.parse(r.classificationAt))||
    !["approve","reject"].includes(r.action)||typeof r.remember!=="boolean"||r.remember&&r.action!=="approve"||
    !Number.isSafeInteger(r.projectRevision)||r.projectRevision<1||typeof r.projectName!=="string"||r.projectName.length>120||
    !categories.includes(r.documentCategory)||typeof r.relativeDestination!=="string"||r.relativeDestination.length>700||
    typeof r.folder!=="string"||!["review-required","auto-candidate","hold","blocked"].includes(r.disposition)||
    typeof r.policyVersion!=="string"||r.policyVersion.length>50||r.executionAllowed!==false||
    r.action==="approve"&&!["review-required","auto-candidate"].includes(r.disposition))return false;
  try{return folders([r.folder])[0]===r.folder&&r.relativeDestination.split("/").slice(1,-1).join("/")===r.folder;}catch{return false;}
}
export class ReviewStore{
  private records:ReviewRecord[]=[];
  constructor(private readonly file:string){
    if(!existsSync(file))return;
    if(statSync(file).size>MAX_BYTES)throw new Error("Review history exceeds limit");
    const raw=JSON.parse(readFileSync(file,"utf8")) as {version?:number;records?:unknown[]};
    if(raw.version!==1||!Array.isArray(raw.records)||raw.records.length>LIMIT||!raw.records.every(valid)||
      new Set(raw.records.map(r=>r.id)).size!==raw.records.length)throw new Error("Invalid review history");
    this.records=raw.records.map(r=>({...r}));
  }
  private save(next:ReviewRecord[]):void{
    if(next.length>LIMIT)throw new Error("Review history full; forget old records first");
    const data=JSON.stringify({version:1,records:next});
    if(Buffer.byteLength(data)>MAX_BYTES)throw new Error("Review history exceeds limit");
    mkdirSync(dirname(this.file),{recursive:true});const temp=this.file+"."+randomUUID()+".tmp";
    try{const fd=openSync(temp,"wx",0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,this.file);this.records=next;}
    finally{rmSync(temp,{force:true});}
  }
  add(record:ReviewRecord):void{
    if(!valid(record)||this.records.some(r=>r.id===record.id||r.planId===record.planId))throw new Error("Invalid or repeated review");
    this.save([...this.records,{...record}]);
  }
  list(roots:Set<string>):ReviewRecord[]{return this.records.filter(r=>roots.has(r.sourceRootId)&&roots.has(r.workspaceRootId)).slice(-200).reverse().map(r=>({...r}));}
  remove(id:string,roots:Set<string>):void{
    const row=this.records.find(r=>r.id===id&&roots.has(r.sourceRootId)&&roots.has(r.workspaceRootId));
    if(!row)throw new Error("Review unavailable");
    this.save(this.records.filter(r=>r.id!==id));
  }
  removeRoot(id:string):void{const next=this.records.filter(r=>r.sourceRootId!==id&&r.workspaceRootId!==id);if(next.length!==this.records.length)this.save(next);}
  hints(plan:EvaluatedFolderPlan):ReviewHint[]{
    const latest=new Map<string,ReviewRecord>();
    for(const r of this.records)if(r.sourceRootId===plan.sourceRootId&&r.workspaceRootId===plan.workspaceRootId&&r.projectId===plan.projectId&&r.projectRevision===plan.projectRevision&&r.documentCategory===plan.documentCategory)
      latest.set(r.sourceSha256,r);
    const counts=new Map<string,number>();
    for(const r of latest.values())if(r.sourceSha256!==plan.sourceSha256&&r.action==="approve"&&r.remember)counts.set(r.folder,(counts.get(r.folder)??0)+1);
    return [...counts].map(([folder,count])=>({folder,count})).sort((a,b)=>b.count-a.count||a.folder.localeCompare(b.folder)).slice(0,5);
  }
}
