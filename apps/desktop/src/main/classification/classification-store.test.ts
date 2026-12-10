import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { mkdtempSync,readFileSync,rmSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClassificationStore } from "./classification-store";
import type { DocumentClassification } from "../../shared/contracts";
let dir:string,file:string,store:ClassificationStore;
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),"kolf-classification-store-"));file=join(dir,"classifications.json");store=new ClassificationStore(file);});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
const sample=(patch:Partial<DocumentClassification>={}):DocumentClassification=>({
  jobId:"11111111-1111-4111-8111-111111111111",rootId:"inbox-1",sourceSha256:"a".repeat(64),
  classifiedAt:new Date().toISOString(),profile:"local",providerId:"ollama",model:"llama-test",
  documentType:"report",title:"Monthly report",summary:"A test report.",documentDate:null,versionLabel:null,
  topics:["finance"],projectCandidates:[],suggestedNewProject:null,confidence:75,evidence:[{field:"title",quote:"Monthly report"}],
  warnings:[],inputTokens:100,outputTokens:50,costUsd:0,...patch
});
describe("ClassificationStore",()=>{
  it("persists and retrieves a classification only for the exact source hash",()=>{
    store.save(sample());const reopened=new ClassificationStore(file);
    expect(reopened.get(sample().jobId,"inbox-1","a".repeat(64))?.title).toBe("Monthly report");
    expect(reopened.get(sample().jobId,"inbox-1","b".repeat(64))).toBeUndefined();
  });
  it("replaces the prior result for the same intake job",()=>{
    store.save(sample());store.save(sample({title:"Corrected title"}));
    expect(new ClassificationStore(file).get(sample().jobId,"inbox-1","a".repeat(64))?.title).toBe("Corrected title");
  });
  it("never stores the full extracted document or prompt",()=>{
    store.save(sample());const raw=readFileSync(file,"utf8");
    expect(raw).not.toContain("entire source document");
    expect(raw).not.toContain("system prompt");
    expect(raw).toContain("Monthly report");
  });
  it("removes classification data when an inbox root is revoked",()=>{
    store.save(sample());store.removeRoot("inbox-1");
    expect(new ClassificationStore(file).get(sample().jobId,"inbox-1","a".repeat(64))).toBeUndefined();
  });
  it("fails closed on malformed persisted history",()=>{
    writeFileSync(file,"{broken");expect(()=>new ClassificationStore(file)).toThrow(/invalid/i);
  });
  it("rejects an unknown category and oversized evidence",()=>{
    expect(()=>store.save(sample({documentType:"mystery" as never}))).toThrow(/invalid/i);
    expect(()=>store.save(sample({evidence:[{field:"title",quote:"x".repeat(241)}]}))).toThrow(/invalid/i);
  });
});
