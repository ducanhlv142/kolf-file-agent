import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { appendFileSync,mkdtempSync,mkdirSync,realpathSync,rmSync,statSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RootStore } from "./root-store";
import { AgentRuntime } from "./agent-runtime";
import { IntakeQueue } from "../intake/queue";
import { metadataSignature,fingerprintFile } from "../intake/fingerprint";
import { DocumentStore } from "../documents/document-store";
import type { ParsedDocument } from "../../shared/contracts";
let base:string,inbox:string,rootStore:RootStore,queue:IntakeQueue,documents:DocumentStore,runtime:AgentRuntime;
beforeEach(()=>{
  base=mkdtempSync(join(realpathSync.native(tmpdir()),"kolf-classification-context-"));
  inbox=join(base,"inbox");mkdirSync(inbox);
  rootStore=new RootStore(join(base,"config","roots.json"),[join(base,"config")]);rootStore.grant(inbox,"inbox");
  queue=new IntakeQueue(join(base,"queue.json"));documents=new DocumentStore(join(base,"documents"));
  runtime=new AgentRuntime(rootStore,true,queue,documents);
});
afterEach(()=>rmSync(base,{recursive:true,force:true}));
async function addParsedFile(){
  const path=join(inbox,"report.txt"),text="A verified project report with enough text for classification.";
  writeFileSync(path,text);
  const stat=statSync(path),rootId=rootStore.list()[0]!.id;
  const observation={rootId,name:"report.txt",size:stat.size,signature:metadataSignature(stat)};
  queue.reconcile(rootId,[observation],[observation]);
  const job=queue.list(new Set([rootId]))[0]!,root=rootStore.list()[0]!;
  const sha=await fingerprintFile(job,root,()=>true);
  queue.setFingerprint(job.id,job.signature,{state:"hashed",sha256:sha,attempts:1,hashedAt:new Date().toISOString()});
  const parsed:ParsedDocument={format:"txt",state:"ok",text,headings:[],units:[{label:"Document",kind:"document",start:0,end:text.length}],warnings:[]};
  const summary=documents.save(job.id,sha,parsed);queue.setDocument(job.id,job.signature,summary);
  return {jobId:job.id,sha,path};
}
describe("M10 source-bound classification context",()=>{
  it("returns parsed content only after re-hashing the current Inbox source",async()=>{
    const {jobId,sha}=await addParsedFile();
    const context=await runtime.classificationContext(jobId);
    expect(context.job.fingerprint).toMatchObject({state:"hashed",sha256:sha});
    expect(context.document.text).toContain("verified project report");
  });
  it("rejects a source that changed after document extraction",async()=>{
    const {jobId,path}=await addParsedFile();appendFileSync(path," changed");
    await expect(runtime.classificationContext(jobId)).rejects.toThrow(/changed/i);
  });
  it("rejects unparsed jobs",async()=>{
    const path=join(inbox,"unparsed.txt");writeFileSync(path,"pending");
    const stat=statSync(path),rootId=rootStore.list()[0]!.id;
    const observation={rootId,name:"unparsed.txt",size:stat.size,signature:metadataSignature(stat)};
    queue.reconcile(rootId,[observation],[observation]);
    const job=queue.list(new Set([rootId])).find(x=>x.name==="unparsed.txt")!;
    await expect(runtime.classificationContext(job.id)).rejects.toThrow(/fingerprinted and parsed/i);
  });
});
