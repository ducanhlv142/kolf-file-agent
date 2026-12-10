import { parentPort, workerData } from "node:worker_threads";
import { parseDocument } from "./parse";
const input=workerData as {name:string;bytes:Uint8Array};
if(!parentPort)throw new Error("Worker port required");
const port=parentPort;
void parseDocument(input.name,input.bytes).then(result=>port.postMessage(result)).catch(()=>port.postMessage({format:"unknown",state:"error",text:"",headings:[],units:[],warnings:["worker-error"]}));
