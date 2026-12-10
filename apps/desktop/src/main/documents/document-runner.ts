import type { IntakeJob, RootView, ParsedDocument } from "../../shared/contracts";
import { FingerprintError, fingerprintFile } from "../intake/fingerprint";
import type { IntakeQueue } from "../intake/queue";
import { formatFor, MAX_DOCUMENT_BYTES, outcome, PARSER_VERSION } from "./parse";
import type { DocumentStore } from "./document-store";
import { parseInWorker } from "./worker-client";

export async function verifiedBytes(job:IntakeJob,root:RootView,allowed:()=>boolean):Promise<Uint8Array>{
  if(job.fingerprint?.state!=="hashed")throw new FingerprintError("unsafe");
  if(job.size>MAX_DOCUMENT_BYTES)throw new FingerprintError("too-large");
  const bytes=new Uint8Array(job.size);
  const hash=await fingerprintFile(job,root,allowed,(chunk,offset)=>bytes.set(chunk,offset));
  if(hash!==job.fingerprint.sha256)throw new FingerprintError("changed");
  return bytes;
}
export class DocumentRunner {
  private enabled=false;
  private generation=0;
  private timer:ReturnType<typeof setInterval>|undefined;
  private busy=false;
  error:string|null=null;
  constructor(private readonly queue:IntakeQueue,private readonly store:DocumentStore,
    private readonly roots:()=>RootView[],private readonly validate:(id:string)=>boolean,
    private readonly onError:()=>void,private readonly parse=parseInWorker){}
  start():void{
    if(this.enabled)return;this.enabled=true;this.generation++;this.error=null;
    this.timer=setInterval(()=>void this.tick(),1500);void this.tick();
  }
  stop():void{
    this.enabled=false;this.generation++;if(this.timer)clearInterval(this.timer);this.timer=undefined;
  }
  async tick():Promise<void>{
    if(!this.enabled||this.busy)return;this.busy=true;const generation=this.generation;
    try{
      const roots=new Map(this.roots().filter(r=>r.available&&r.role==="inbox").map(r=>[r.id,r]));
      const job=this.queue.list(new Set(roots.keys())).find(j=>j.state==="queued"&&j.fingerprint?.state==="hashed"&&
        (!j.document||j.document.parserVersion!==PARSER_VERSION||j.document.sha256!==j.fingerprint.sha256));
      if(!job||job.fingerprint?.state!=="hashed")return;
      const root=roots.get(job.rootId);if(!root)return;
      const allowed=()=>this.enabled&&this.generation===generation&&this.validate(root.id)&&this.queue.isCurrent(job.id,job.signature);
      let result:ParsedDocument;const format=formatFor(job.name);
      if(format==="unknown"||format==="image")result=outcome(format,"unsupported",format==="image"?"ocr-not-installed":"unsupported-format");
      else if(job.size>MAX_DOCUMENT_BYTES)result=outcome(format,"error","size-limit");
      else{
        try{
          const bytes=await verifiedBytes(job,root,allowed);
          if(!allowed())return;
          result=await this.parse(job.name,bytes,allowed);
          // Recheck original bytes after worker returns before publishing a result.
          if(!allowed())return;
          if(await fingerprintFile(job,root,allowed)!==job.fingerprint.sha256)throw new FingerprintError("changed");
        }catch(error){
          if(!allowed())return;
          const code=error instanceof FingerprintError?error.code:"io";
          result=outcome(format,"error","source-"+code);
        }
      }
      if(!allowed())return;
      const summary=this.store.save(job.id,job.fingerprint.sha256,result);
      if(!this.queue.setDocument(job.id,job.signature,summary))this.store.remove(job.id);
    }catch{
      this.error="Unable to persist document extraction";this.stop();this.onError();
    }finally{this.busy=false;}
  }
}
