import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, appendFileSync, lstatSync, linkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IntakeJob, RootView } from "../../shared/contracts";
import { failedFingerprint, fingerprintFile, FingerprintError, MAX_HASH_BYTES, metadataSignature, shouldHash } from "./fingerprint";
let base: string, root: RootView;
beforeEach(() => {
  base = mkdtempSync(join(realpathSync.native(tmpdir()), "kolf-hash-"));
  const path = join(base, "inbox"); mkdirSync(path);
  root = { id: "root", path, role: "inbox", available: true, grantedAt: "2026-01-01" };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
function make(name: string, value: string): IntakeJob {
  const p = join(root.path,name); writeFileSync(p,value); const stat = lstatSync(p);
  return { id:name, rootId:root.id,name,size:stat.size,signature:metadataSignature(stat),detectedAt:"2026-01-01",state:"queued" };
}
describe("M04 fingerprint", () => {
  it("matches known SHA-256", async () => {
    expect(await fingerprintFile(make("a.txt","abc"),root,()=>true)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("matches bytes across different names and separates changed bytes", async () => {
    const a = await fingerprintFile(make("a.txt","abc"),root,()=>true);
    expect(await fingerprintFile(make("b.txt","abc"),root,()=>true)).toBe(a);
    expect(await fingerprintFile(make("c.txt","abd"),root,()=>true)).not.toBe(a);
  });
  it("handles empty files", async () => {
    expect(await fingerprintFile(make("empty.txt",""),root,()=>true)).toBe(createHash("sha256").digest("hex"));
  });
  it("handles multiple chunks", async () => {
    const value="xyz".repeat(300000);
    expect(await fingerprintFile(make("big.txt",value),root,()=>true)).toBe(createHash("sha256").update(value).digest("hex"));
  });
  it("rejects changed metadata", async () => {
    const job=make("a.txt","abc"); appendFileSync(join(root.path,job.name),"d");
    await expect(fingerprintFile(job,root,()=>true)).rejects.toMatchObject({code:"changed"});
  });
  it("rejects missing files", async () => {
    const job=make("a.txt","abc"); rmSync(join(root.path,job.name));
    await expect(fingerprintFile(job,root,()=>true)).rejects.toMatchObject({code:"changed"});
  });
  it("rejects traversal and workspace roots", async () => {
    const job=make("a.txt","abc");
    await expect(fingerprintFile({...job,name:"../a.txt"},root,()=>true)).rejects.toMatchObject({code:"unsafe"});
    await expect(fingerprintFile(job,{...root,role:"workspace"},()=>true)).rejects.toMatchObject({code:"unsafe"});
  });
  it("rejects hard-linked files", async () => {
    const job=make("a.txt","abc"); linkSync(join(root.path,job.name),join(base,"alias.txt"));
    await expect(fingerprintFile(job,root,()=>true)).rejects.toMatchObject({code:"unsafe"});
  });
  it("rejects oversized jobs", async () => {
    const job=make("a.txt","abc");
    await expect(fingerprintFile({...job,size:MAX_HASH_BYTES+1},root,()=>true)).rejects.toMatchObject({code:"too-large"});
  });
  it("cancels when permission is lost during read", async () => {
    const job=make("a.txt","abc"); let calls=0;
    await expect(fingerprintFile(job,root,()=>++calls<4)).rejects.toMatchObject({code:"cancelled"});
  });
  it("rejects a file changed while being read", async () => {
    const job=make("a.txt","abc".repeat(200000)); let calls=0;
    await expect(fingerprintFile(job,root,()=>{
      if (++calls===5) appendFileSync(join(root.path,job.name),"changed");
      return true;
    })).rejects.toMatchObject({code:"changed"});
  });
  it("bounds retry and ignores cancellation", () => {
    const j=make("a.txt","abc");
    const f=failedFingerprint(new FingerprintError("io"),1,100)!;
    expect(shouldHash({...j,fingerprint:f},100)).toBe(false);
    expect(shouldHash({...j,fingerprint:f},30100)).toBe(true);
    expect(failedFingerprint(new FingerprintError("io"),3,100)?.state).toBe("failed");
    expect(failedFingerprint(new FingerprintError("cancelled"),1,100)).toBeUndefined();
    expect(shouldHash({...j,state:"missing"},100)).toBe(false);
  });
});
