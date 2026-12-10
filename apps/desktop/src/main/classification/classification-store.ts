import { existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, fsyncSync, closeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import type { DocumentCategory, DocumentClassification, ProviderId, TaskProfile } from "../../shared/contracts";

const MAX_ENTRIES=10000;
const MAX_STORE_BYTES=32*1024*1024;
const categories:DocumentCategory[]=["contract","report","drawing","invoice","meeting_minutes","technical_specification","correspondence","presentation","spreadsheet","source_code","manual","other","unknown"];
const profiles:TaskProfile[]=["local","standard","complex"];
const providers:ProviderId[]=["openai","anthropic","ollama"];
const evidenceFields=["document_type","title","date","version","project","topic"];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function boundedText(value:unknown,max:number,allowEmpty=false):value is string{
  return typeof value==="string"&&value.length<=max&&(allowEmpty||value.trim().length>0);
}
function integer(value:unknown,min:number,max:number):value is number{
  return typeof value==="number"&&Number.isInteger(value)&&value>=min&&value<=max;
}
function validDate(value:unknown):boolean{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+"T00:00:00.000Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function validClassification(value:unknown):value is DocumentClassification{
  if(!value||typeof value!=="object")return false;
  const c=value as Partial<DocumentClassification>;
  if(typeof c.jobId!=="string"||!uuid.test(c.jobId)||typeof c.rootId!=="string"||!c.rootId||c.rootId.length>100||
    typeof c.sourceSha256!=="string"||!/^[a-f0-9]{64}$/.test(c.sourceSha256)||
    typeof c.classifiedAt!=="string"||!Number.isFinite(Date.parse(c.classifiedAt))||
    !profiles.includes(c.profile as TaskProfile)||!providers.includes(c.providerId as ProviderId)||
    !boundedText(c.model,120)||!categories.includes(c.documentType as DocumentCategory)||
    !boundedText(c.title,160)||!boundedText(c.summary,600,true)||
    !(c.documentDate===null||validDate(c.documentDate))||
    !(c.versionLabel===null||boundedText(c.versionLabel,80))||
    !integer(c.confidence,0,100)||!integer(c.inputTokens,0,100000000)||!integer(c.outputTokens,0,100000000)||
    typeof c.costUsd!=="number"||!Number.isFinite(c.costUsd)||c.costUsd<0||c.costUsd>1000000)return false;
  if(!Array.isArray(c.topics)||c.topics.length>8||!c.topics.every(x=>boundedText(x,80)))return false;
  if(!Array.isArray(c.projectCandidates)||c.projectCandidates.length>3)return false;
  const projectIds=new Set<string>();
  for(const p of c.projectCandidates){
    if(!p||typeof p!=="object"||typeof p.projectId!=="string"||!uuid.test(p.projectId)||projectIds.has(p.projectId)||
      !boundedText(p.name,120)||!integer(p.confidence,0,100)||!boundedText(p.reason,240)||
      !Array.isArray(p.evidence)||p.evidence.length<1||p.evidence.length>3||!p.evidence.every(x=>boundedText(x,240)))return false;
    projectIds.add(p.projectId);
  }
  if(!(c.suggestedNewProject===null||boundedText(c.suggestedNewProject,120)))return false;
  if(!Array.isArray(c.evidence)||c.evidence.length>8||!c.evidence.every(e=>e&&typeof e==="object"&&
    evidenceFields.includes(e.field)&&boundedText(e.quote,240)))return false;
  if(!Array.isArray(c.warnings)||c.warnings.length>20||!c.warnings.every(x=>boundedText(x,100)))return false;
  return true;
}
function copy(value:DocumentClassification):DocumentClassification{
  return {...value,topics:[...value.topics],projectCandidates:value.projectCandidates.map(p=>({...p,evidence:[...p.evidence]})),
    evidence:value.evidence.map(e=>({...e})),warnings:[...value.warnings]};
}
export class ClassificationStore{
  private entries:DocumentClassification[]=[];
  constructor(private readonly file:string){
    if(!existsSync(file))return;
    if(statSync(file).size>MAX_STORE_BYTES)throw new Error("Classification history exceeds the local storage limit.");
    let parsed:unknown;try{parsed=JSON.parse(readFileSync(file,"utf8"));}catch{throw new Error("Classification history is invalid.");}
    if(!parsed||typeof parsed!=="object")throw new Error("Unsupported classification history.");
    const data=parsed as Record<string,unknown>;
    if(data.version!==1||!Array.isArray(data.entries)||data.entries.length>MAX_ENTRIES||!data.entries.every(validClassification))
      throw new Error("Classification history failed validation.");
    const ids=new Set<string>();
    for(const entry of data.entries as DocumentClassification[]){
      if(ids.has(entry.jobId))throw new Error("Duplicate classification history identity.");
      ids.add(entry.jobId);
    }
    this.entries=(data.entries as DocumentClassification[]).map(copy);
  }
  private persist(next:DocumentClassification[]):void{
    mkdirSync(dirname(this.file),{recursive:true});
    const temp=this.file+"."+process.pid+"."+randomUUID()+".tmp";
    try{
      const serialized=JSON.stringify({version:1,entries:next})+"\n";
      if(Buffer.byteLength(serialized,"utf8")>MAX_STORE_BYTES)throw new Error("Classification history exceeds the local storage limit.");
      const fd=openSync(temp,"wx",0o600);
      try{writeFileSync(fd,serialized,"utf8");fsyncSync(fd);}finally{closeSync(fd);}
      renameSync(temp,this.file);
      this.entries=next;
    }finally{rmSync(temp,{force:true});}
  }
  get(jobId:string,rootId:string,sha256:string):DocumentClassification|undefined{
    const item=this.entries.find(e=>e.jobId===jobId&&e.rootId===rootId&&e.sourceSha256===sha256);
    return item?copy(item):undefined;
  }
  save(value:DocumentClassification):void{
    if(!validClassification(value))throw new Error("Invalid document classification.");
    const next=this.entries.filter(e=>e.jobId!==value.jobId);
    next.push(copy(value));
    this.persist(next.slice(-MAX_ENTRIES));
  }
  removeRoot(rootId:string):void{
    const next=this.entries.filter(e=>e.rootId!==rootId);
    if(next.length===this.entries.length)return;
    this.persist(next);
  }
  removeJob(jobId:string):void{
    const next=this.entries.filter(e=>e.jobId!==jobId);
    if(next.length===this.entries.length)return;
    this.persist(next);
  }
}
