import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync,lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IntakeQueue } from "../intake/queue";
import { metadataSignature } from "../intake/fingerprint";
import { DocumentStore } from "./document-store";
import { DocumentRunner,verifiedBytes } from "./document-runner";
import { parseDocument } from "./parse";
import type { RootView } from "../../shared/contracts";
let base:string,root:RootView,queue:IntakeQueue,store:DocumentStore,runner:DocumentRunner|undefined;
beforeEach(()=>{
  base=mkdtempSync(join(realpathSync.native(tmpdir()),"kolf-doc-"));
  const folder=join(base,"inbox");mkdirSync(folder);
  root={id:"root",path:folder,role:"inbox",available:true,grantedAt:"2026-01-01"};
  queue=new IntakeQueue(join(base,"queue.json"));store=new DocumentStore(join(base,"docs"));
});
afterEach(()=>{runner?.stop();runner=undefined;rmSync(base,{recursive:true,force:true});});
function add(text="hello",name="a.txt"){
  const path=join(root.path,name);writeFileSync(path,text);const stat=lstatSync(path);
  const o={rootId:root.id,name,size:stat.size,signature:metadataSignature(stat)};queue.reconcile(root.id,[o],[o]);
  const job=queue.list(new Set([root.id]))[0]!;
  queue.setFingerprint(job.id,job.signature,{state:"hashed",sha256:createHash("sha256").update(text).digest("hex"),attempts:1,hashedAt:"2026-01-01"});
  return queue.list(new Set([root.id]))[0]!;
}
describe("M05 document pipeline",()=>{
  it("verifies exact bytes and rejects hash mismatch",async()=>{
    const job=add();
    expect(Buffer.from(await verifiedBytes(job,root,()=>true)).toString()).toBe("hello");
    await expect(verifiedBytes({...job,fingerprint:{state:"hashed",sha256:"0".repeat(64),attempts:1,hashedAt:"2026-01-01"}},root,()=>true)).rejects.toMatchObject({code:"changed"});
  });
  it("extracts and persists summary plus separate content",async()=>{
    const job=add("Project Alpha");
    runner=new DocumentRunner(queue,store,()=>[root],()=>true,()=>{},parseDocument);
    runner.start();
    await vi.waitFor(()=>expect(queue.list(new Set([root.id]))[0]?.document?.state).toBe("ok"),{timeout:3000});
    runner.stop();
    const reopened=new IntakeQueue(join(base,"queue.json")).list(new Set([root.id]))[0]!;
    expect(store.read(job.id,reopened.document!).text).toBe("Project Alpha");
    store.remove(job.id);expect(()=>store.read(job.id,reopened.document!)).toThrow();
  });
  it("rejects cache path traversal",()=>{
    expect(()=>store.remove("../outside")).toThrow();
  });
  it("does not parse unknown extensions",async()=>{
    add("opaque","a.dwg");const parser=vi.fn(parseDocument);
    runner=new DocumentRunner(queue,store,()=>[root],()=>true,()=>{},parser);
    runner.start();await vi.waitFor(()=>expect(queue.list(new Set([root.id]))[0]?.document?.state).toBe("unsupported"));
    expect(parser).not.toHaveBeenCalled();
  });
});
