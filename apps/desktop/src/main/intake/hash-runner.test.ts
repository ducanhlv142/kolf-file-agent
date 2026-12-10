import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RootView } from "../../shared/contracts";
import { IntakeQueue, type Observation } from "./queue";
import { HashRunner } from "./hash-runner";
import { FingerprintError } from "./fingerprint";
import { RootStore } from "../runtime/root-store";
import { AgentRuntime } from "../runtime/agent-runtime";

const hash = "a".repeat(64);
let base: string, queue: IntakeQueue, root: RootView, file: string;
let runner: HashRunner | undefined;
beforeEach(() => {
  base = mkdtempSync(join(realpathSync.native(tmpdir()), "kolf-runner-"));
  const path = join(base, "inbox"); mkdirSync(path);
  root = { id:"root", path, role:"inbox", available:true, grantedAt:"2026-01-01" };
  file = join(base,"queue.json"); queue = new IntakeQueue(file);
});
afterEach(() => { runner?.stop(); runner = undefined; rmSync(base,{recursive:true,force:true}); });
function observation(name = "a.txt", signature = "first", rootId = root.id): Observation {
  return { rootId, name, signature, size:3 };
}
function add(o: Observation) { queue.reconcile(o.rootId,[o],[o]); }
const jobs = () => queue.list(new Set([root.id]));
describe("M04 persistent fingerprint runner", () => {
  it("persists successful hashes and does not hash again after reopening", async () => {
    add(observation());
    const fake = vi.fn(async () => hash);
    runner = new HashRunner(queue,()=>[root],()=>true,()=>{},fake);
    runner.start();
    await vi.waitFor(()=>expect(jobs()[0]?.fingerprint?.state).toBe("hashed"));
    runner.stop();
    const reopened = new IntakeQueue(file);
    expect(reopened.list(new Set([root.id]))[0]?.fingerprint).toMatchObject({state:"hashed",sha256:hash});
    runner = new HashRunner(reopened,()=>[root],()=>true,()=>{},fake);
    runner.start(); await runner.tick(); runner.stop();
    expect(fake).toHaveBeenCalledTimes(1);
  });
  it("refuses an outdated result after a job is superseded", () => {
    add(observation()); const previous=jobs()[0]!;
    add(observation("a.txt","second"));
    expect(queue.setFingerprint(previous.id,previous.signature,{state:"hashed",sha256:hash,attempts:1,hashedAt:"2026-01-01"})).toBe(false);
    expect(jobs()[1]?.fingerprint).toBeUndefined();
  });
  it("does not persist a result after stop", async () => {
    add(observation());
    let resolve!: (value:string)=>void;
    const fake = vi.fn(() => new Promise<string>(r=>{resolve=r;}));
    runner = new HashRunner(queue,()=>[root],()=>true,()=>{},fake);
    runner.start(); expect(fake).toHaveBeenCalledTimes(1);
    runner.stop(); resolve(hash);
    await Promise.resolve(); await Promise.resolve();
    expect(jobs()[0]?.fingerprint).toBeUndefined();
  });
  it("persists bounded retry state for I/O errors", async () => {
    add(observation());
    runner = new HashRunner(queue,()=>[root],()=>true,()=>{},async()=>{throw new FingerprintError("io");},()=>1000);
    runner.start();
    await vi.waitFor(()=>expect(jobs()[0]?.fingerprint).toMatchObject({state:"retry",attempts:1,nextAttemptAt:31000}));
  });
  it("rejects malformed fingerprint records", () => {
    add(observation()); const j=jobs()[0]!;
    expect(()=>queue.setFingerprint(j.id,j.signature,{state:"hashed",sha256:"bad",attempts:1,hashedAt:"2026-01-01"})).toThrow();
  });
  it("counts duplicate groups only among current authorized available jobs", () => {
    const store = new RootStore(join(base,"roots.json"),[]);
    store.grant(root.path,"inbox");
    const id=store.list()[0]!.id;
    const a=observation("a.txt","a",id), b=observation("b.txt","b",id);
    queue.reconcile(id,[a,b],[a,b]);
    for(const j of queue.list(new Set([id]))) queue.setFingerprint(j.id,j.signature,{state:"hashed",sha256:hash,attempts:1,hashedAt:"2026-01-01"});
    const runtime=new AgentRuntime(store,false,queue);
    expect(runtime.intake()).toMatchObject({hashed:2,duplicateGroups:1,duplicateFiles:2});
    queue.reconcile(id,[a],[a]);
    expect(runtime.intake()).toMatchObject({hashed:1,duplicateGroups:0,duplicateFiles:0});
    runtime.revoke(id);
    expect(runtime.intake()).toMatchObject({hashed:0,duplicateGroups:0,duplicateFiles:0,jobs:[]});
  });
});
