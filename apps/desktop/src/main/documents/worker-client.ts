import { Worker } from "node:worker_threads";
import type { ParsedDocument } from "../../shared/contracts";
import { formatFor, outcome } from "./parse";
import { validParsed } from "./document-store";

// Separate V8 worker, not an operating-system security sandbox.
export function parseInWorker(name:string,bytes:Uint8Array,allowed:()=>boolean):Promise<ParsedDocument>{
  return new Promise((resolve)=>{
    const format=formatFor(name);
    if(!allowed()){resolve(outcome(format,"error","cancelled"));return;}
    const worker=new Worker(new URL("./parser-worker.js",import.meta.url),{
      workerData:{name,bytes},execArgv:[],
      resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:32,stackSizeMb:4}
    });
    let done=false;
    function finish(result:ParsedDocument){
      if(done)return;done=true;clearTimeout(timeout);clearInterval(cancel);
      void worker.terminate().catch(()=>{});
      resolve(result);
    }
    const timeout=setTimeout(()=>finish(outcome(format,"error","parser-timeout")),30_000);
    const cancel=setInterval(()=>{if(!allowed())finish(outcome(format,"error","cancelled"));},250);
    worker.once("message",(result:unknown)=>finish(validParsed(result)&&result.format===format?result:outcome(format,"error","invalid-worker-result")));
    worker.once("error",()=>finish(outcome(format,"error","worker-error")));
    worker.once("exit",()=>finish(outcome(format,"error","worker-exit")));
  });
}
