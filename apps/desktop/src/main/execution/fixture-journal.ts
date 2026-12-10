import { randomUUID, createHash } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync, unlinkSync, linkSync, type Stats } from "node:fs";
import { join } from "node:path";
import { createFixtureExecutor, MAX_FIXTURE_BYTES, type FixtureRequest, type FixtureSource } from "./fixture-executor";
import { inspectDirectory, sameDirectory, isWithin } from "../runtime/root-policy";
import { metadataSignature } from "../intake/fingerprint";

type Phase="prepared"|"staged"|"published"|"committed"|"aborted"|"undo-prepared"|"undo-staged"|"undo-restored"|"undone"|"attention";
export type FaultPoint="prepared"|"backup-written"|"staged"|"linked"|"published"|"source-removed"|"undo-prepared"|"undo-staged"|"undo-linked"|"undo-restored"|"undo-target-removed";
interface Identity {dev:number;ino:number;size:number;}
export interface FixtureTransaction {
  version:1; id:string; request:FixtureRequest; phase:Phase; updatedAt:string;
  stage?:Identity; restored?:Identity; target?:FixtureSource; restoredSource?:FixtureSource; issue?:string;
}
const phases:Phase[]=["prepared","staged","published","committed","aborted","undo-prepared","undo-staged","undo-restored","undone","attention"];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const identity=(s:Stats):Identity=>({dev:s.dev,ino:s.ino,size:s.size});
const same=(a:Identity,b:Identity)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size;
const equalPath=(a:string,b:string)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
function pathParts(value:string):string[]{
  if(typeof value!=="string"||value.length>240)throw new Error("Invalid relative path");
  const parts=value.split("/");
  if(parts.length>8||parts.some(p=>!p||p.length>255||p.trim()!==p||p==="."||p===".."||/[<>:"/\\|?*]/.test(p)||/[. ]$/.test(p)||
    [...p].some(c=>c.charCodeAt(0)<32)||/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i.test(p)))throw new Error("Unsafe relative path");
  return parts;
}
function stat(path:string):Stats|null{
  try{return lstatSync(path);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e;}
}
function validSource(s:FixtureSource):boolean{
  if(!s||!["inbox","workspace"].includes(s.area)||typeof s.signature!=="string"||s.signature.length>300||
    !/^[a-f0-9]{64}$/.test(s.sha256)||!Number.isSafeInteger(s.size)||s.size<0||s.size>MAX_FIXTURE_BYTES)return false;
  pathParts(s.relativePath);return true;
}
function validIdentity(s:Identity|undefined):boolean{return !!s&&[s.dev,s.ino,s.size].every(n=>Number.isFinite(n)&&n>=0)&&s.size<=MAX_FIXTURE_BYTES;}
function validateRequest(r:FixtureRequest):void{
  if(!r||!["copy","move","rename"].includes(r.operation)||!validSource(r.source))throw new Error("Invalid fixture transaction");
  const parts=pathParts(r.destination);
  if(r.operation==="rename"){
    if(r.source.area!=="workspace"||equalPath(r.source.relativePath,r.destination)||
      pathParts(r.source.relativePath).slice(0,-1).join("/")!==parts.slice(0,-1).join("/"))throw new Error("Invalid fixture rename");
  }else if(r.source.area!=="inbox")throw new Error("Invalid fixture source area");
}
function validateRecord(t:FixtureTransaction,id:string):void{
  if(!t||t.version!==1||t.id!==id||!uuid.test(id)||!phases.includes(t.phase)||!Number.isFinite(Date.parse(t.updatedAt)))throw new Error("Invalid journal record");
  validateRequest(t.request);
  if(t.stage!==undefined&&!validIdentity(t.stage)||t.restored!==undefined&&!validIdentity(t.restored))throw new Error("Invalid journal identity");
  for(const s of [t.target,t.restoredSource])if(s!==undefined&&(!validSource(s)||s.sha256!==t.request.source.sha256||s.size!==t.request.source.size))throw new Error("Invalid journal snapshot");
  if(t.target&&(t.target.area!=="workspace"||t.target.relativePath!==t.request.destination))throw new Error("Invalid journal target");
  if(t.restoredSource&&(t.restoredSource.area!==t.request.source.area||t.restoredSource.relativePath!==t.request.source.relativePath))throw new Error("Invalid restored source");
}
// Synthetic fixtures only. No caller-supplied root and no production/IPC entry point.
export function createJournaledFixture(){
  const fixture=createFixtureExecutor();
  const journal=join(fixture.base,"journal");mkdirSync(journal);
  const roots={inbox:inspectDirectory(fixture.inbox),workspace:inspectDirectory(fixture.workspace),journal:inspectDirectory(journal),base:inspectDirectory(fixture.base)};
  function guard(){if(!Object.values(roots).every(sameDirectory))throw new Error("Fixture root identity changed");}
  function resolve(area:"inbox"|"workspace",relative:string,create=false):string{
    guard();const parts=pathParts(relative),root=roots[area].path;let current=root;
    for(const part of parts.slice(0,-1)){
      current=join(current,part);
      if(!isWithin(root,current))throw new Error("Path escapes fixture");
      if(!stat(current)){if(!create)throw new Error("Fixture parent missing");mkdirSync(current);}
      const s=lstatSync(current);
      if(!s.isDirectory()||s.isSymbolicLink()||!equalPath(realpathSync.native(current),current))throw new Error("Unsafe fixture parent");
    }
    const result=join(current,parts.at(-1)!);
    if(!isWithin(root,result)||process.platform==="win32"&&result.length>=260)throw new Error("Unsafe fixture destination");
    return result;
  }
  function privatePath(id:string,suffix:string):string{
    guard();if(!uuid.test(id))throw new Error("Invalid journal ID");return join(journal,id+suffix);
  }
  function writeExclusive(path:string,data:Buffer):void{
    const fd=openSync(path,"wx",0o600);
    try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}
  }
  function checkedBytes(path:string,links=1):{data:Buffer;stat:Stats}{
    guard();const s=lstatSync(path);
    if(!s.isFile()||s.isSymbolicLink()||s.nlink<1||s.nlink>links||s.size>MAX_FIXTURE_BYTES||!equalPath(realpathSync.native(path),path))throw new Error("Unsafe journal file");
    const data=readFileSync(path),after=lstatSync(path);
    if(metadataSignature(s)!==metadataSignature(after)||data.length!==s.size)throw new Error("File changed during verification");
    return {data,stat:after};
  }
  function save(t:FixtureTransaction):FixtureTransaction{
    const next={...t,updatedAt:new Date().toISOString()};validateRecord(next,next.id);
    const path=privatePath(t.id,".json"),temp=privatePath(t.id,"."+randomUUID()+".tmp");
    if(stat(path))checkedBytes(path);
    writeExclusive(temp,Buffer.from(JSON.stringify(next)));
    renameSync(temp,path);return next;
  }
  function load(id:string):FixtureTransaction{
    const data=checkedBytes(privatePath(id,".json")).data;
    if(data.length>65536)throw new Error("Journal record too large");
    const t=JSON.parse(data.toString("utf8")) as FixtureTransaction;validateRecord(t,id);return t;
  }
  function set(t:FixtureTransaction,phase:Phase,patch:Partial<FixtureTransaction>={}):FixtureTransaction{return save({...t,...patch,phase});}
  function snapshotMatches(expected:FixtureSource):boolean{
    try{const actual=fixture.snapshot(expected.area,expected.relativePath);return actual.sha256===expected.sha256&&actual.signature===expected.signature&&actual.size===expected.size;}catch{return false;}
  }
  function checkedContent(path:string,expected:FixtureSource,links=1):Stats{
    const actual=checkedBytes(path,links);
    if(actual.data.length!==expected.size||hash(actual.data)!==expected.sha256)throw new Error("Content integrity mismatch");
    return actual.stat;
  }
  function owned(path:string,expected:FixtureSource,owner:Identity,links=1):void{
    if(!same(identity(checkedContent(path,expected,links)),owner))throw new Error("File ownership changed");
  }
  function backup(t:FixtureTransaction):Buffer{
    const data=checkedBytes(privatePath(t.id,".backup")).data;
    if(data.length!==t.request.source.size||hash(data)!==t.request.source.sha256)throw new Error("Backup integrity mismatch");
    return data;
  }
  function removeStage(t:FixtureTransaction,suffix:".stage"|".undo",owner:Identity):void{
    const path=privatePath(t.id,suffix);
    if(stat(path)){owned(path,t.request.source,owner,2);unlinkSync(path);}
  }
  function attention(t:FixtureTransaction,issue:string):FixtureTransaction{return set(t,"attention",{issue});}
  function start(request:FixtureRequest,fault?:(p:FaultPoint)=>void):FixtureTransaction{
    validateRequest(request);guard();
    const records=history();
    if(records.length>=100)throw new Error("Fixture journal transaction limit reached");
    if(records.some(t=>!["committed","aborted","undone"].includes(t.phase)))throw new Error("Recover or review unfinished fixture transactions first");
    if(!snapshotMatches(request.source))throw new Error("Fixture source changed");
    // Check destination without creating anything, including when parents do not yet exist.
    let cursor=roots.workspace.path;
    for(const part of pathParts(request.destination)){
      cursor=join(cursor,part);const s=stat(cursor);
      if(!s)break;
      if(cursor===join(roots.workspace.path,...pathParts(request.destination)))throw new Error("Destination already exists");
      if(!s.isDirectory()||s.isSymbolicLink()||!equalPath(realpathSync.native(cursor),cursor))throw new Error("Unsafe destination parent");
    }
    let t=save({version:1,id:randomUUID(),request:structuredClone(request),phase:"prepared",updatedAt:new Date().toISOString()});
    fault?.("prepared");
    const source=resolve(request.source.area,request.source.relativePath);
    const bytes=checkedBytes(source).data;
    if(hash(bytes)!==request.source.sha256||!snapshotMatches(request.source))throw new Error("Fixture source changed");
    writeExclusive(privatePath(t.id,".backup"),bytes);backup(t);fault?.("backup-written");
    const stage=privatePath(t.id,".stage");writeExclusive(stage,bytes);
    t=set(t,"staged",{stage:identity(checkedContent(stage,request.source))});fault?.("staged");
    const to=resolve("workspace",request.destination,true);
    if(!snapshotMatches(request.source))throw new Error("Fixture source changed");
    // Same-volume hard-link publication is exclusive; no existing target is overwritten.
    linkSync(stage,to);fault?.("linked");
    owned(to,request.source,t.stage!,2);removeStage(t,".stage",t.stage!);
    const target=fixture.snapshot("workspace",request.destination);
    t=set(t,"published",{target});fault?.("published");
    if(!snapshotMatches(request.source)||!snapshotMatches(target))throw new Error("Fixture changed before commit");
    if(request.operation!=="copy"){unlinkSync(resolve(request.source.area,request.source.relativePath));fault?.("source-removed");}
    return set(t,"committed");
  }
  function recover(id:string):FixtureTransaction{
    let t=load(id);const r=t.request;
    if(["committed","aborted","undone","attention"].includes(t.phase))return t;
    if(t.phase.startsWith("undo-"))return recoverUndo(t);
    try{
      if(t.phase==="prepared"){
        // No publication can occur before durable staged identity. Leave private artifacts for inspection.
        if(!snapshotMatches(r.source))return attention(t,"Source changed before publication");
        return set(t,"aborted");
      }
      if(!t.stage)throw new Error("Missing stage identity");
      backup(t);
      const stage=privatePath(id,".stage");
      // resolve without creating folders; absent parents imply absent target.
      let dest:string|undefined;
      try{dest=resolve("workspace",r.destination);}catch(e){if((e as Error).message!=="Fixture parent missing")throw e;}
      const destExists=dest!==undefined&&stat(dest)!==null;
      if(destExists)owned(dest!,r.source,t.stage,2);
      if(stat(stage))removeStage(t,".stage",t.stage);
      const src=resolve(r.source.area,r.source.relativePath),sourceExists=stat(src)!==null;
      if(!sourceExists&&r.operation!=="copy"&&destExists&&t.phase==="published"){
        if(!t.target||!snapshotMatches(t.target))throw new Error("Published destination changed");
        return set(t,"committed");
      }
      if(!snapshotMatches(r.source))throw new Error("Source changed; cannot roll back");
      if(destExists){
        if(t.phase==="published"&&(!t.target||!snapshotMatches(t.target)))throw new Error("Published destination changed");
        owned(dest!,r.source,t.stage);unlinkSync(dest!);
      }
      return set(t,"aborted");
    }catch(e){return attention(t,e instanceof Error?e.message:"Recovery failed");}
  }
  function undo(id:string,fault?:(p:FaultPoint)=>void):FixtureTransaction{
    let t=load(id);
    if(t.phase==="undone")return t;
    if(history().some(other=>other.id!==id&&!["committed","aborted","undone"].includes(other.phase)))throw new Error("Recover or review unfinished fixture transactions first");
    if(t.phase!=="committed"||!t.target||!t.stage)throw new Error("Only committed transactions can be undone");
    const r=t.request;
    if(!snapshotMatches(t.target))return attention(t,"Destination changed; undo refused");
    backup(t);
    const source=resolve(r.source.area,r.source.relativePath);
    if(r.operation==="copy"){
      if(!snapshotMatches(r.source))return attention(t,"Original changed; undo refused");
    }else if(stat(source))return attention(t,"Original location occupied; undo refused");
    t=set(t,"undo-prepared");fault?.("undo-prepared");
    if(r.operation!=="copy"){
      const stage=privatePath(id,".undo");writeExclusive(stage,backup(t));
      t=set(t,"undo-staged",{restored:identity(checkedContent(stage,r.source))});fault?.("undo-staged");
      linkSync(stage,source);fault?.("undo-linked");
      owned(source,r.source,t.restored!,2);removeStage(t,".undo",t.restored!);
      t=set(t,"undo-restored",{restoredSource:fixture.snapshot(r.source.area,r.source.relativePath)});fault?.("undo-restored");
    }
    if(!snapshotMatches(t.target!))return attention(t,"Destination changed during undo");
    if(!snapshotMatches(r.operation==="copy"?r.source:t.restoredSource!))return attention(t,"Restored source changed");
    unlinkSync(resolve("workspace",r.destination));fault?.("undo-target-removed");
    return set(t,"undone");
  }
  function recoverUndo(t:FixtureTransaction):FixtureTransaction{
    try{
      const r=t.request,src=resolve(r.source.area,r.source.relativePath),dest=resolve("workspace",r.destination);
      backup(t);
      if(r.operation!=="copy"&&t.phase==="undo-prepared"){
        if(stat(src)||!t.target||!snapshotMatches(t.target))throw new Error("Undo state ambiguous");
        // No publication before undo-staged. Do not reuse an uncertain private stage.
        if(stat(privatePath(t.id,".undo")))throw new Error("Incomplete private undo stage");
        return set(t,"committed");
      }
      if(r.operation!=="copy"&&t.phase==="undo-staged"){
        if(!t.restored)throw new Error("Missing restore identity");
        const stage=privatePath(t.id,".undo");
        if(!stat(src)){
          if(!t.target||!snapshotMatches(t.target))throw new Error("Undo destination changed");
          removeStage(t,".undo",t.restored);return set(t,"committed");
        }
        owned(src,r.source,t.restored,2);removeStage(t,".undo",t.restored);
        t=set(t,"undo-restored",{restoredSource:fixture.snapshot(r.source.area,r.source.relativePath)});
      }
      const source=r.operation==="copy"?r.source:t.restoredSource;
      if(!source||!snapshotMatches(source))throw new Error("Restored source changed");
      if(stat(dest)){
        if(!t.target||!snapshotMatches(t.target))throw new Error("Undo destination changed");
        unlinkSync(dest);
      }
      return set(t,"undone");
    }catch(e){return attention(t,e instanceof Error?e.message:"Undo recovery failed");}
  }
  function history():FixtureTransaction[]{
    guard();return readdirSync(journal).filter(n=>n.endsWith(".json")).map(n=>load(n.slice(0,-5))).sort((a,b)=>a.updatedAt.localeCompare(b.updatedAt));
  }
  // Fresh handles always reload journal from disk. No arbitrary-path reopen.
  function reopen(){guard();return Object.freeze({start,recover,undo,history,load});}
  return Object.freeze({base:fixture.base,inbox:fixture.inbox,workspace:fixture.workspace,snapshot:fixture.snapshot,journal,reopen,...reopen()});
}
