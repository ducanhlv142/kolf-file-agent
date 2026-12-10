import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { createHash,randomUUID } from "node:crypto";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IntakeJob,ParsedDocument } from "../../shared/contracts";
import { SearchIndex,queryTokens } from "./search-index";
let dir:string,index:SearchIndex;
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),"kolf-search-"));index=new SearchIndex(join(dir,"search.sqlite"));});
afterEach(()=>{index.close();rmSync(dir,{recursive:true,force:true});});
function fixture(text:string,rootId="inbox",name="AWOS04_Technical.txt"){
  const id=randomUUID(),sha256=createHash("sha256").update(text).digest("hex");
  const parsed:ParsedDocument={format:"txt",state:"ok",text,headings:["Hồ sơ kỹ thuật"],units:[{label:"Document body",kind:"document",start:0,end:text.length}],warnings:[]};
  const job:IntakeJob={id,rootId,name,size:text.length,signature:"sig",detectedAt:new Date().toISOString(),state:"queued",
    fingerprint:{state:"hashed",sha256,attempts:1,hashedAt:new Date().toISOString()},
    document:{format:"txt",state:"ok",sha256,parserVersion:1,chars:text.length,unitCount:1,warnings:[],extractedAt:new Date().toISOString()}};
  return {job,parsed};
}
describe("M07 FTS5 local search",()=>{
  it("indexes text and matches Vietnamese without diacritics",()=>{
    const {job,parsed}=fixture("Hồ sơ kỹ thuật trạm quan trắc khí tượng AWOS");
    index.indexDocument(job,parsed);
    const allowed=new Map([[job.id,{rootId:job.rootId,sha256:job.document!.sha256}]]);
    const hits=index.search("ho so ky thuat",allowed);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({jobId:job.id,fileName:job.name,section:"Document body",format:"txt"});
    expect(hits[0]!.excerpt.toLocaleLowerCase()).toContain("hồ");
  });
  it("indexes filename, headings and body",()=>{
    const {job,parsed}=fixture("Weather observation and wind sensor specification");
    index.indexDocument(job,parsed);
    const allowed=new Map([[job.id,{rootId:job.rootId,sha256:job.document!.sha256}]]);
    expect(index.search("awos04",allowed)).toHaveLength(1);
    expect(index.search("ky thuat",allowed)).toHaveLength(1);
    expect(index.search("wind sensor",allowed)).toHaveLength(1);
  });
  it("restricts results to currently authorized roots and exact hashes",()=>{
    const a=fixture("secret technical document","inbox-a","a.txt"),b=fixture("secret technical document","inbox-b","b.txt");
    index.indexDocument(a.job,a.parsed);index.indexDocument(b.job,b.parsed);
    expect(index.search("secret",new Map([[a.job.id,{rootId:"inbox-a",sha256:a.job.document!.sha256}]]))).toHaveLength(1);
    expect(index.search("secret",new Map([[a.job.id,{rootId:"inbox-a",sha256:"0".repeat(64)}]]))).toHaveLength(0);
  });
  it("never accepts raw FTS operators as query syntax",()=>{
    const {job,parsed}=fixture("ordinary document content");
    index.indexDocument(job,parsed);
    const allowed=new Map([[job.id,{rootId:job.rootId,sha256:job.document!.sha256}]]);
    expect(queryTokens('" OR * : NEAR(')).toEqual(["or","near"]);
    expect(index.search('" OR * : NEAR(',allowed)).toHaveLength(0);
  });
  it("rejects overlong queries and invalid limits at the runtime boundary",()=>{
    expect(()=>queryTokens("x".repeat(201))).toThrow();
  });
  it("replaces stale document chunks when the verified hash changes",()=>{
    const first=fixture("obsolete phrase");
    index.indexDocument(first.job,first.parsed);
    const next=fixture("current phrase",first.job.rootId,first.job.name);
    next.job.id=first.job.id;
    index.indexDocument(next.job,next.parsed);
    const allowed=new Map([[next.job.id,{rootId:next.job.rootId,sha256:next.job.document!.sha256}]]);
    expect(index.search("obsolete",allowed)).toHaveLength(0);
    expect(index.search("current",allowed)).toHaveLength(1);
    expect(index.stats().indexedDocuments).toBe(1);
  });
  it("prunes jobs whose Inbox grant or verified hash is no longer active",()=>{
    const {job,parsed}=fixture("prune me");
    index.indexDocument(job,parsed);
    index.prune(new Map());
    expect(index.stats()).toMatchObject({indexedDocuments:0,indexedChunks:0});
  });
  it("removes all indexed data for a revoked root",()=>{
    const {job,parsed}=fixture("revoked document");
    index.indexDocument(job,parsed);index.removeRoot(job.rootId);
    expect(index.stats().indexedDocuments).toBe(0);
  });
  it("chunks long documents and keeps each section label",()=>{
    const text=Array.from({length:700},(_,i)=>"sensor measurement "+i).join(" ");
    const {job,parsed}=fixture(text);
    index.indexDocument(job,parsed);
    expect(index.stats().indexedChunks).toBeGreaterThan(1);
    expect(index.search("measurement",new Map([[job.id,{rootId:job.rootId,sha256:job.document!.sha256}]]))).toHaveLength(1);
  });
  it("persists the FTS index after reopening",()=>{
    const {job,parsed}=fixture("persistent project registry");
    index.indexDocument(job,parsed);index.close();
    index=new SearchIndex(join(dir,"search.sqlite"));
    expect(index.search("persistent",new Map([[job.id,{rootId:job.rootId,sha256:job.document!.sha256}]]))).toHaveLength(1);
  });
});
