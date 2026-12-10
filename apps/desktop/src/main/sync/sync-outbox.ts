import { randomUUID } from "node:crypto";
import { closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,rmSync,statSync,writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { requireId,validateChange,validateMetadata,type ProjectChange,type SyncReply } from "./team-domain";
interface Entry{change:ProjectChange;state:"pending"|"conflict";}
interface State{version:1;actor:string;teamId:string;consentEpoch:number|null;entries:Entry[];}
const LIMIT=200,MAX_BYTES=4*1024*1024;
// Fixture-only local queue; intentionally no HTTP transport or production IPC.
export class SyncOutbox{
  private state:State;
  constructor(private readonly file:string,actor:string,teamId:string){
    requireId(actor);requireId(teamId);
    this.state={version:1,actor,teamId,consentEpoch:null,entries:[]};
    if(!existsSync(file))return;
    if(statSync(file).size>MAX_BYTES)throw new Error("Outbox too large");
    const raw=JSON.parse(readFileSync(file,"utf8")) as Partial<State>;
    if(!raw||raw.version!==1||raw.actor!==actor||raw.teamId!==teamId||
      !(raw.consentEpoch===null||typeof raw.consentEpoch==="number"&&Number.isSafeInteger(raw.consentEpoch)&&raw.consentEpoch>0)||
      !Array.isArray(raw.entries)||raw.entries.length>LIMIT)throw new Error("Invalid outbox identity or state");
    const seen=new Set<string>();
    const entries=raw.entries.map(e=>{
      if(!e||!["pending","conflict"].includes(e.state))throw new Error("Invalid outbox entry");
      const change=validateChange(e.change);
      if(change.teamId!==teamId||change.consentEpoch!==raw.consentEpoch||seen.has(change.operationId))throw new Error("Invalid outbox scope");
      seen.add(change.operationId);return {change,state:e.state};
    });
    this.state={version:1,actor,teamId,consentEpoch:raw.consentEpoch,entries};
  }
  private save(next:State):void{
    const data=JSON.stringify(next);
    if(Buffer.byteLength(data)>MAX_BYTES)throw new Error("Outbox too large");
    mkdirSync(dirname(this.file),{recursive:true});const temp=this.file+"."+randomUUID()+".tmp";
    try{const fd=openSync(temp,"wx",0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,this.file);this.state=next;}
    finally{rmSync(temp,{force:true});}
  }
  setConsent(epoch:number|null):void{
    if(epoch!==null&&(!Number.isSafeInteger(epoch)||epoch<=0))throw new Error("Invalid consent epoch");
    // Changing consent requires fresh, explicit enqueue; never replay an old grant.
    if(epoch!==this.state.consentEpoch)this.save({...this.state,consentEpoch:epoch,entries:[]});
  }
  list():Entry[]{return structuredClone(this.state.entries);}
  enqueue(projectId:string,baseRevision:number,metadata:unknown):ProjectChange{
    if(this.state.consentEpoch===null)throw new Error("Sync consent required");
    if(this.state.entries.length>=LIMIT)throw new Error("Outbox full");
    if(this.state.entries.some(e=>e.change.projectId===projectId))throw new Error("Resolve existing project change first");
    const change=validateChange({operationId:randomUUID(),teamId:this.state.teamId,projectId,baseRevision,consentEpoch:this.state.consentEpoch,metadata:validateMetadata(metadata)});
    this.save({...this.state,entries:[...this.state.entries,{change,state:"pending"}]});return structuredClone(change);
  }
  flushOne(send:(actor:string,change:ProjectChange)=>SyncReply):SyncReply|null{
    if(this.state.consentEpoch===null)throw new Error("Sync consent required");
    const entry=this.state.entries.find(e=>e.state==="pending");
    if(!entry)return null;
    // If transport or persistence fails, retain the operation ID for idempotent retry.
    const reply=send(this.state.actor,structuredClone(entry.change));
    if(reply.status!=="applied"&&reply.status!=="conflict")throw new Error("Invalid sync response");
    const entries=reply.status==="applied"?this.state.entries.filter(e=>e.change.operationId!==entry.change.operationId):
      this.state.entries.map(e=>e.change.operationId===entry.change.operationId?{...e,state:"conflict" as const}:e);
    this.save({...this.state,entries});return structuredClone(reply);
  }
  discard(operationId:string):void{
    if(!this.state.entries.some(e=>e.change.operationId===operationId))throw new Error("Unknown queued operation");
    this.save({...this.state,entries:this.state.entries.filter(e=>e.change.operationId!==operationId)});
  }
}
