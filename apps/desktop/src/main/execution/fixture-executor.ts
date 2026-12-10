import { createHash } from "node:crypto";
import { closeSync, constants, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, realpathSync, unlinkSync, writeSync, fstatSync, type Stats } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectDirectory, isWithin, sameDirectory, type DirectoryIdentity } from "../runtime/root-policy";
import { metadataSignature } from "../intake/fingerprint";

// Deliberately not wired to Electron, IPC, plans or user grants. Only fresh fixtures.
export const MAX_FIXTURE_BYTES=16*1024*1024;
const CHUNK=256*1024;
export interface FixtureSource { area:"inbox"|"workspace"; relativePath:string; sha256:string; signature:string; size:number; }
export interface FixtureRequest { operation:"copy"|"move"|"rename"; source:FixtureSource; destination:string; }
export interface FixtureResult { operation:FixtureRequest["operation"]; destination:string; sha256:string; bytes:number; sourceRetained:boolean; createdFolders:string[]; }
function safePart(value:string):boolean{
  return value.length>0&&value.length<=255&&value===value.trim()&&value!=="."&&value!==".."&&
    !/[<>:"/\\|?*]/.test(value)&&!/[. ]$/.test(value)&&!Array.from(value).some(c=>c.charCodeAt(0)<32)&&
    !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i.test(value);
}
function parts(value:string):string[]{
  if(typeof value!=="string"||value.length>240)throw new Error("Invalid fixture path");
  const list=value.split("/");
  if(list.length>8||!list.every(safePart))throw new Error("Unsafe fixture path");
  return list;
}
function samePath(a:string,b:string):boolean{return process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;}
function stat(path:string):Stats|null{
  try{return lstatSync(path);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e;}
}
function regular(s:Stats):void{
  if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1)throw new Error("Unsafe fixture source or target");
  if(s.size>MAX_FIXTURE_BYTES)throw new Error("Fixture size limit exceeded");
}
function checkFile(path:string):Stats{
  const s=lstatSync(path);regular(s);
  if(!samePath(realpathSync.native(path),path))throw new Error("Unsafe fixture file alias");
  return s;
}
function verify(s:Stats,expected:FixtureSource):void{
  regular(s);
  if(s.size!==expected.size||metadataSignature(s)!==expected.signature)throw new Error("Fixture source changed");
}
function hashFd(fd:number,size:number,onChunk?:(chunk:Buffer)=>void):string{
  const hash=createHash("sha256"),buffer=Buffer.alloc(CHUNK);
  let offset=0;
  while(offset<size){
    const n=readSync(fd,buffer,0,Math.min(CHUNK,size-offset),offset);
    if(n<=0)throw new Error("Fixture file changed during read");
    const chunk=buffer.subarray(0,n);hash.update(chunk);onChunk?.(chunk);offset+=n;
  }
  if(readSync(fd,buffer,0,1,size)!==0)throw new Error("Fixture file grew during read");
  return hash.digest("hex");
}
const readFlags=constants.O_RDONLY|(process.platform==="win32"?0:constants.O_NOFOLLOW|constants.O_NONBLOCK);
function checkedFolder(path:string):void{
  const s=lstatSync(path);
  if(!s.isDirectory()||s.isSymbolicLink()||!samePath(realpathSync.native(path),path))throw new Error("Unsafe fixture directory");
}
export function createFixtureExecutor(){
  const base=mkdtempSync(join(realpathSync.native(tmpdir()),"kolf-execution-"));
  const inbox=join(base,"inbox"),workspace=join(base,"workspace");
  mkdirSync(inbox);mkdirSync(workspace);
  const identities={base:inspectDirectory(base),inbox:inspectDirectory(inbox),workspace:inspectDirectory(workspace)};
  function assertRoots():void{
    if(!Object.values(identities).every(sameDirectory))throw new Error("Fixture root changed");
  }
  function resolveFile(area:FixtureSource["area"],relativePath:string,create=false,created:string[]=[]):string{
    assertRoots();
    if(area!=="inbox"&&area!=="workspace")throw new Error("Unknown fixture area");
    const segments=parts(relativePath),root:DirectoryIdentity=identities[area];
    let current=root.path;
    for(let i=0;i<segments.length-1;i++){
      current=join(current,segments[i]!);
      if(!isWithin(root.path,current))throw new Error("Fixture path escapes root");
      if(!stat(current)){
        if(!create)throw new Error("Fixture parent missing");
        assertRoots();
        mkdirSync(current);
        created.push(segments.slice(0,i+1).join("/"));
      }
      checkedFolder(current);
    }
    const result=join(current,segments.at(-1)!);
    if(!isWithin(root.path,result)||samePath(root.path,result))throw new Error("Fixture path escapes root");
    if(process.platform==="win32"&&result.length>=260)throw new Error("Fixture path too long");
    return result;
  }
  function snapshot(area:FixtureSource["area"],relativePath:string):FixtureSource{
    const path=resolveFile(area,relativePath),s=checkFile(path);
    const source:FixtureSource={area,relativePath,size:s.size,signature:metadataSignature(s),sha256:""};
    const fd=openSync(path,readFlags);
    try{
      verify(fstatSync(fd),source);source.sha256=hashFd(fd,source.size);
      verify(fstatSync(fd),source);verify(checkFile(path),source);assertRoots();
      return source;
    }finally{closeSync(fd);}
  }
  function execute(request:FixtureRequest):FixtureResult{
    const {operation,source,destination}=request;
    if(!["copy","move","rename"].includes(operation))throw new Error("Unsupported fixture operation");
    if((operation==="rename"&&source.area!=="workspace")||(operation!=="rename"&&source.area!=="inbox"))
      throw new Error("Invalid fixture operation area");
    if(!/^[a-f0-9]{64}$/.test(source.sha256)||!Number.isSafeInteger(source.size)||source.size<0||source.size>MAX_FIXTURE_BYTES)
      throw new Error("Invalid fixture source identity");
    const from=resolveFile(source.area,source.relativePath);
    const destParts=parts(destination);
    if(operation==="rename"&&parts(source.relativePath).slice(0,-1).join("/")!==destParts.slice(0,-1).join("/"))
      throw new Error("Rename must stay within the same fixture folder");
    if(operation==="rename"&&samePath(source.relativePath,destination))throw new Error("Source equals destination");
    verify(checkFile(from),source);
    const fd=openSync(from,readFlags);
    const createdFolders:string[]=[];
    try{
      verify(fstatSync(fd),source);
      if(hashFd(fd,source.size)!==source.sha256)throw new Error("Fixture source hash mismatch");
      verify(fstatSync(fd),source);verify(checkFile(from),source);
      const to=resolveFile("workspace",destination,true,createdFolders);
      if(samePath(from,to)||stat(to))throw new Error("Fixture destination already exists");
      // Exclusive creation is the no-overwrite boundary, even if a name appears after the check.
      const targetFd=openSync(to,"wx+",0o600);
      try{
        const copiedHash=hashFd(fd,source.size,chunk=>{
          let written=0;
          while(written<chunk.length){
            const n=writeSync(targetFd,chunk,written,chunk.length-written,null);
            if(n<=0)throw new Error("Fixture copy made no progress");
            written+=n;
          }
        });
        fsyncSync(targetFd);
        const targetStat=fstatSync(targetFd);regular(targetStat);
        if(copiedHash!==source.sha256||targetStat.size!==source.size||hashFd(targetFd,source.size)!==source.sha256)
          throw new Error("Fixture destination verification failed");
        if(metadataSignature(checkFile(to))!==metadataSignature(targetStat))throw new Error("Fixture target changed");
        assertRoots();verify(fstatSync(fd),source);verify(checkFile(from),source);
      }finally{closeSync(targetFd);}
      // Reopen and verify the published file and source before any source removal.
      const target=snapshot("workspace",destination);
      if(target.sha256!==source.sha256||target.size!==source.size)throw new Error("Fixture destination verification failed");
      const current=snapshot(source.area,source.relativePath);
      if(current.sha256!==source.sha256||current.signature!==source.signature)throw new Error("Fixture source changed");
      if(operation!=="copy"){
        assertRoots();
        if(resolveFile(source.area,source.relativePath)!==from||resolveFile("workspace",destination)!==to)throw new Error("Fixture path changed");
        verify(checkFile(from),source);
        if(metadataSignature(checkFile(to))!==target.signature)throw new Error("Fixture destination changed");
        // Only synthetic fixture data. Real unlink must be gated by M14's durable journal.
        unlinkSync(from);
      }
      return {operation,destination,sha256:target.sha256,bytes:source.size,sourceRetained:operation==="copy",createdFolders};
    }finally{closeSync(fd);}
  }
  return Object.freeze({base,inbox,workspace,snapshot,execute});
}
