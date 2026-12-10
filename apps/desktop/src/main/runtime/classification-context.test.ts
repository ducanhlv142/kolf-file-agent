import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { appendFileSync,existsSync,mkdtempSync,mkdirSync,realpathSync,rmSync,statSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RootStore } from "./root-store";
import { AgentRuntime } from "./agent-runtime";
import { IntakeQueue } from "../intake/queue";
import { metadataSignature,fingerprintFile } from "../intake/fingerprint";
import { DocumentStore } from "../documents/document-store";
import { ClassificationStore } from "../classification/classification-store";
import { ProjectStore } from "../projects/project-store";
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

describe("M12 policy integration",()=>{
  async function setupPlan(){
    const {jobId,sha,path}=await addParsedFile();
    const workspace=join(base,"workspace");mkdirSync(workspace);
    rootStore.grant(workspace,"workspace");
    const roots=rootStore.list(),root=roots.find(r=>r.role==="workspace")!,source=roots.find(r=>r.role==="inbox")!;
    const registry=new ProjectStore(":memory:",()=>rootStore.list());
    const project=registry.create({rootId:root.id,name:"Verified Project",folderName:"Verified_Project",description:"",aliases:[],keywords:["report"],folders:["Reports"]});
    const classifications=new ClassificationStore(join(base,"classifications.json"));
    classifications.save({jobId,rootId:source.id,sourceSha256:sha,classifiedAt:new Date().toISOString(),profile:"local",providerId:"ollama",model:"test",
      documentType:"report",title:"Project report",summary:"",documentDate:null,versionLabel:null,topics:[],projectCandidates:[{projectId:project.id,name:project.name,confidence:98,reason:"Report content",evidence:["verified project report"]}],
      suggestedNewProject:null,confidence:98,evidence:[{field:"title",quote:"verified project report"}],warnings:[],inputTokens:1,outputTokens:1,costUsd:0});
    runtime=new AgentRuntime(rootStore,true,queue,documents,undefined,()=>registry.list(),classifications);
    return {jobId,project,registry,workspace,source,path};
  }
  it("returns main-process policy with dry-run and no filesystem mutation",async()=>{
    const fixture=await setupPlan();
    try{
      const plan=await runtime.previewFolderPlan(fixture.jobId,fixture.project.id);
      expect(plan.policy).toMatchObject({disposition:"review-required",executionAllowed:false,approvalRequired:true});
      expect(plan.policy.reasons).toContain("new-folder-required");
      expect(existsSync(join(fixture.workspace,"Verified_Project"))).toBe(false);
      expect(existsSync(fixture.path)).toBe(true);
    }finally{fixture.registry.close();}
  });
  it("rejects changed source before evaluating policy",async()=>{
    const fixture=await setupPlan();
    try{
      appendFileSync(fixture.path," modified");
      await expect(runtime.previewFolderPlan(fixture.jobId,fixture.project.id)).rejects.toThrow(/changed/i);
    }finally{fixture.registry.close();}
  });
  it("rejects a revoked workspace before evaluating policy",async()=>{
    const fixture=await setupPlan();
    try{
      rootStore.revoke(fixture.project.rootId);
      await expect(runtime.previewFolderPlan(fixture.jobId,fixture.project.id)).rejects.toThrow(/available registered project/i);
    }finally{fixture.registry.close();}
  });
});
