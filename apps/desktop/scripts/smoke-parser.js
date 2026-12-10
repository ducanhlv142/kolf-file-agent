import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
const worker = new Worker(new URL("../out/main/parser-worker.js", import.meta.url), {
  workerData: {name:"fixture.txt",bytes:new TextEncoder().encode("KOLF worker smoke")},
  execArgv:[]
});
try {
  const result=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Worker smoke timed out")),10000);
    worker.once("message",value=>{clearTimeout(timer);resolve(value);});
    worker.once("error",error=>{clearTimeout(timer);reject(error);});
    worker.once("exit",code=>{clearTimeout(timer);reject(new Error("Worker exited: "+code));});
  });
  assert.equal(result.state,"ok");
  assert.equal(result.text,"KOLF worker smoke");
  console.log("Built parser worker smoke: PASS");
} finally {await worker.terminate();}
