import { randomUUID } from "node:crypto";
import { UUID } from "../account/license";
import { folders } from "../projects/project-policy";

export type TeamRole="owner"|"admin"|"editor"|"viewer";
export interface TeamProject {id:string;label:string;folders:string[];revision:number;}
export interface ProjectChange {operationId:string;teamId:string;projectId:string;baseRevision:number;consentEpoch:number;metadata:{label:string;folders:string[]};}
export type SyncReply={status:"applied";project:TeamProject}|{status:"conflict";current:TeamProject|null};
interface Member {role:TeamRole;consent:boolean;epoch:number;}
interface Receipt {actor:string;change:ProjectChange;reply:SyncReply;}
interface Team {members:Map<string,Member>;projects:Map<string,TeamProject>;receipts:Map<string,Receipt>;}
const roles:TeamRole[]=["owner","admin","editor","viewer"];
export function requireId(id:unknown):asserts id is string{
  if(typeof id!=="string"||!UUID.test(id))throw new Error("Invalid sync identity");
}
function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid sync object");
  return value as Record<string,unknown>;
}
function exactKeys(value:Record<string,unknown>,keys:string[]):void{
  if(Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))throw new Error("Unexpected sync fields");
}
function revision(value:unknown,min=0):number{
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>=Number.MAX_SAFE_INTEGER)throw new Error("Invalid sync revision");
  return value;
}
export function validateMetadata(value:unknown):ProjectChange["metadata"]{
  const r=object(value);exactKeys(r,["label","folders"]);
  if(typeof r.label!=="string"||r.label.length>120||!r.label.trim()||[...r.label].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))throw new Error("Invalid project label");
  return {label:r.label.normalize("NFC").trim(),folders:folders(r.folders)};
}
export function validateChange(value:unknown):ProjectChange{
  const r=object(value);exactKeys(r,["operationId","teamId","projectId","baseRevision","consentEpoch","metadata"]);
  requireId(r.operationId);requireId(r.teamId);requireId(r.projectId);
  return {operationId:r.operationId,teamId:r.teamId,projectId:r.projectId,baseRevision:revision(r.baseRevision),consentEpoch:revision(r.consentEpoch,1),metadata:validateMetadata(r.metadata)};
}

// In-memory protocol reference, not authentication or a deployed backend.
// actor is a trusted test-harness identity, never a renderer/network claim.
export class TeamReplica{
  private readonly teams=new Map<string,Team>();
  createTeam(owner:string):string{
    requireId(owner);if(this.teams.size>=100)throw new Error("Team limit");
    const id=randomUUID();
    this.teams.set(id,{members:new Map([[owner,{role:"owner",consent:false,epoch:0}]]),projects:new Map(),receipts:new Map()});
    return id;
  }
  private access(actor:string,teamId:string):{team:Team;member:Member}{
    requireId(actor);requireId(teamId);
    const team=this.teams.get(teamId),member=team?.members.get(actor);
    if(!team||!member)throw new Error("Team access denied");
    return {team,member};
  }
  setMember(actor:string,teamId:string,target:string,role:Exclude<TeamRole,"owner">|null):void{
    const {team,member}=this.access(actor,teamId);requireId(target);
    if(role!==null&&(!roles.includes(role)||String(role)==="owner"))throw new Error("Invalid member role");
    const old=team.members.get(target);
    if(old?.role==="owner"||target===actor||!["owner","admin"].includes(member.role))throw new Error("Member management denied");
    if(member.role==="admin"&&(old?.role==="admin"||role==="admin"))throw new Error("Member management denied");
    if(role===null){team.members.delete(target);return;}
    if(!old&&team.members.size>=100)throw new Error("Member limit");
    // Rejoining must not revive old consent or stale queued operations.
    if(old){team.members.set(target,{role,consent:false,epoch:old.epoch+1});}
    else team.members.set(target,{role,consent:false,epoch:0});
  }
  setConsent(actor:string,teamId:string,enabled:boolean):number{
    const {team,member}=this.access(actor,teamId);
    if(typeof enabled!=="boolean")throw new Error("Invalid consent");
    // Team-wide monotonically increasing epoch across membership removal/rejoin.
    const epoch=(this.epochs.get(teamId)??0)+1;
    if(!Number.isSafeInteger(epoch))throw new Error("Consent epoch exhausted");
    this.epochs.set(teamId,epoch);member.epoch=epoch;member.consent=enabled;return epoch;
  }
  private readonly epochs=new Map<string,number>();
  list(actor:string,teamId:string):TeamProject[]{
    const {team,member}=this.access(actor,teamId);
    if(!member.consent)throw new Error("Team sync consent required");
    return Array.from(team.projects.values(),p=>structuredClone(p));
  }
  apply(actor:string,input:unknown):SyncReply{
    const change=validateChange(input),{team,member}=this.access(actor,change.teamId);
    if(!member.consent||change.consentEpoch!==member.epoch)throw new Error("Team sync consent required or changed");
    if(member.role==="viewer")throw new Error("Team write denied");
    const prior=team.receipts.get(change.operationId);
    if(prior){
      if(prior.actor!==actor||JSON.stringify(prior.change)!==JSON.stringify(change))throw new Error("Operation identity collision");
      return structuredClone(prior.reply);
    }
    if(team.receipts.size>=5000)throw new Error("Receipt capacity reached");
    const current=team.projects.get(change.projectId);
    let reply:SyncReply;
    if((current?.revision??0)!==change.baseRevision)reply={status:"conflict",current:current?structuredClone(current):null};
    else{
      if(!current&&team.projects.size>=500)throw new Error("Project limit");
      const project:TeamProject={id:change.projectId,...change.metadata,revision:(current?.revision??0)+1};
      team.projects.set(project.id,structuredClone(project));reply={status:"applied",project};
    }
    team.receipts.set(change.operationId,{actor,change:structuredClone(change),reply:structuredClone(reply)});
    return structuredClone(reply);
  }
}
