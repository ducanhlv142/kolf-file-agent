import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, appendFileSync, symlinkSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IntakeQueue } from "./queue";
import { IntakeWatcher, isCandidate, scanRoot } from "./watcher";
import type { RootView } from "../../shared/contracts";
let base: string, root: RootView, file: string, queue: IntakeQueue, now: number, watcher: IntakeWatcher, failed: boolean;
const ids = () => new Set([root.id]);
const tick = (ms: number) => { now += ms; watcher.tick(); };
beforeEach(() => {
  base = mkdtempSync(join(realpathSync.native(tmpdir()), "kolf-intake-"));
  const folder = join(base, "inbox"); mkdirSync(folder);
  root = { id: "inbox-1", path: folder, role: "inbox", grantedAt: "2026-01-01", available: true };
  file = join(base, "queue.json"); queue = new IntakeQueue(file); now = 0; failed = false;
  watcher = new IntakeWatcher(queue, () => [root], () => { failed = true; }, () => root.available, () => now);
});
afterEach(() => { watcher.stop(); rmSync(base, { recursive: true, force: true }); });
describe("M03 intake", () => {
  it("waits three observations across six seconds", () => {
    writeFileSync(join(root.path, "report.docx"), "a");
    tick(0); tick(3000); expect(queue.list(ids())).toHaveLength(0);
    tick(3000); expect(queue.list(ids())).toHaveLength(1);
  });
  it("resets stability when a file grows", () => {
    const p = join(root.path, "report.pdf"); writeFileSync(p, "a");
    tick(0); tick(3000); appendFileSync(p, "more"); tick(3000); tick(3000);
    expect(queue.list(ids())).toHaveLength(0); tick(3000); expect(queue.list(ids())).toHaveLength(1);
  });
  it("ignores temporary and hidden files", () => {
    for (const n of ["a.crdownload", "a.part", "a.tmp", "~$a.docx", ".hidden", "desktop.ini"]) {
      expect(isCandidate(n)).toBe(false); writeFileSync(join(root.path,n), "x");
    }
    tick(0); tick(3000); tick(3000); expect(queue.list(ids())).toHaveLength(0);
  });
  it("does not recurse into subdirectories", () => {
    mkdirSync(join(root.path,"nested")); writeFileSync(join(root.path,"nested","a.txt"),"x");
    expect(scanRoot(root, () => true)).toEqual([]);
  });
  it("does not follow linked directories", () => {
    const target = join(base,"outside"); mkdirSync(target); writeFileSync(join(target,"secret.txt"),"x");
    symlinkSync(target, join(root.path,"link"), process.platform === "win32" ? "junction" : "dir");
    expect(scanRoot(root, () => true)).toEqual([]);
  });
  it("deduplicates scans and restart", () => {
    writeFileSync(join(root.path,"a.txt"),"x"); tick(0); tick(3000); tick(3000); tick(3000);
    const previous = queue.list(ids())[0]?.id;
    const reopened = new IntakeQueue(file);
    const w = new IntakeWatcher(reopened, () => [root], () => {}, () => true, () => now);
    w.tick(); now += 3000; w.tick(); now += 3000; w.tick(); w.stop();
    expect(reopened.list(ids())).toHaveLength(1); expect(reopened.list(ids())[0]?.id).toBe(previous);
  });
  it("marks removed files missing", () => {
    const p = join(root.path,"a.txt"); writeFileSync(p,"x"); tick(0); tick(3000); tick(3000);
    rmSync(p); tick(3000); expect(queue.list(ids())[0]?.state).toBe("missing");
  });
  it("supersedes modified jobs and creates a new stable job", () => {
    const p = join(root.path,"a.txt"); writeFileSync(p,"x"); tick(0); tick(3000); tick(3000);
    appendFileSync(p,"new"); tick(3000); expect(queue.list(ids())[0]?.state).toBe("superseded");
    tick(3000); tick(3000); expect(queue.list(ids()).map(j=>j.state)).toEqual(["superseded","queued"]);
  });
  it("recognizes a completed download after rename", () => {
    const p = join(root.path,"a.txt.crdownload"); writeFileSync(p,"x"); tick(0); tick(3000);
    renameSync(p,join(root.path,"a.txt")); tick(3000); tick(3000); tick(3000);
    expect(queue.list(ids())[0]?.name).toBe("a.txt");
  });
  it("fails closed if a grant becomes unavailable", () => {
    root.available = false; tick(0); expect(failed).toBe(true); expect(watcher.error).toBeTruthy();
  });
  it("never scans workspace roots", () => {
    root.role = "workspace"; writeFileSync(join(root.path,"a.txt"),"x");
    tick(0); tick(3000); tick(3000); expect(queue.list(ids())).toEqual([]);
  });
  it("hides and removes revoked jobs", () => {
    writeFileSync(join(root.path,"a.txt"),"x"); tick(0); tick(3000); tick(3000);
    expect(queue.list(new Set())).toEqual([]); queue.revoke(root.id);
    expect(new IntakeQueue(file).list(ids())).toEqual([]);
  });
  it("rejects malformed persisted queue", () => {
    writeFileSync(file,"{broken"); const bad = new IntakeQueue(file);
    expect(bad.configError).toBe(true); expect(()=>bad.reconcile(root.id,[],[])).toThrow();
  });
});
