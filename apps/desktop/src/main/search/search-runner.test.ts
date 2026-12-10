import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync,mkdirSync,realpathSync,rmSync,lstatSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IntakeQueue } from "../intake/queue";
import { metadataSignature } from "../intake/fingerprint";
import { DocumentStore } from "../documents/document-store";
import type { RootView } from "../../shared/contracts";
import { SearchIndex } from "./search-index";
import { SearchRunner } from "./search-runner";
let dir:string,root:RootView,queue:IntakeQueue,documents:DocumentStore,index:SearchIndex,runner:SearchRunner|undefined;
beforeEach(()=>{
  dir=mkdtempSync(join(realpathSync.native(tmpdir()),"kolf-search-runner-"));
  const inbox=join(dir,"inbox");mkdirSync(inbox);
  root={id:"inbox-1",path:inbox,role:"inbox",available:true,grantedAt:"2026-01-01"};
  queue=new IntakeQueue(join(dir,"queue.json"));documents=new DocumentStore(join(dir,"documents"));index=new SearchIndex(join(dir,"search.sqlite"));
});
afterEach(()=>{runner?.stop();index.close();rmSync(dir,{recursive:true,force:true});});
function prepare(){
  const text="Hồ sơ kỹ thuật AWOS sensor station";
  const path=join(root.path,"AWOS04.txt");writeFileSync(path,text);
  const stat=lstatSync(path),observation={rootId:root.id,name:"AWOS04.txt",size:stat.size,signature:metadataSignature(stat)};
  queue.reconcile(root.id,[observation],[observation]);
  let job=queue.list(new Set([root.id]))[0]!;
  const sha256=createHash("sha256").update(text).digest("hex");
  queue.setFingerprint(job.id,job.signature,{state:"hashed",sha256,attempts:1,hashedAt:"2026-01-01"});
  job=queue.list(new Set([root.id]))[0]!;
  const parsed=awaitParse(text);
  const summary=documents.save(job.id,sha256,parsed);
  queue.setDocument(job.id,job.signature,summary);
  return queue.list(new Set([root.id]))[0]!;
}
function awaitParse(text:string){return {format:"txt" as const,state:"ok" as const,text,headings:[],units:[{label:"AWOS04.txt",kind:"document" as const,start:0,end:text.length}],warnings:[]};}
describe("M07 SearchRunner",()=>{
  it("indexes verified parsed documents only while the agent runs",()=>{
    const job=prepare();
    runner=new SearchRunner(queue,documents,index,()=>[root],id=>id===root.id);
    expect(index.stats().indexedDocuments).toBe(0);
    runner.start();
    expect(index.stats().indexedDocuments).toBe(1);
    const hits=index.search("ho so ky thuat",new Map([[job.id,{rootId:root.id,sha256:job.document!.sha256}]]));
    expect(hits).toHaveLength(1);
    runner.stop();
  });
  it("prunes search entries after an Inbox item is no longer queued",()=>{
    prepare();runner=new SearchRunner(queue,documents,index,()=>[root],id=>id===root.id);runner.start();
    expect(index.stats().indexedDocuments).toBe(1);
    runner.stop();queue.reconcile(root.id,[],[]);runner=new SearchRunner(queue,documents,index,()=>[root],id=>id===root.id);
    runner.start();expect(index.stats().indexedDocuments).toBe(0);
  });
});
