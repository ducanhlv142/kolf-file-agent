import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, renameSync, symlinkSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RootStore } from "./root-store";
import { AgentRuntime } from "./agent-runtime";
import { isWithin, inspectDirectory } from "./root-policy";
let base: string, input: string, output: string, config: string;
beforeEach(() => {
  base = mkdtempSync(join(realpathSync.native(tmpdir()), "kolf-m02-"));
  input = join(base, "inbox"); output = join(base, "projects"); config = join(base, "config", "roots.json");
  mkdirSync(input); mkdirSync(output);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
const store = () => new RootStore(config, [join(base, "config")]);
describe("M02 roots and lifecycle", () => {
  it("starts stopped and cannot start without a grant", () => {
    const runtime = new AgentRuntime(store(), true);
    expect(runtime.snapshot().state).toBe("stopped");
    expect(() => runtime.setRunning(true)).toThrow();
  });
  it("persists a canonical grant and defaults to stopped after restart", () => {
    const runtime = new AgentRuntime(store(), true);
    runtime.grant(input, "inbox");
    expect(runtime.setRunning(true).state).toBe("running");
    const restarted = new AgentRuntime(store(), true);
    expect(restarted.snapshot().roots[0]?.role).toBe("inbox");
    expect(restarted.snapshot().state).toBe("stopped");
  });
  it("rejects duplicate and nested grants", () => {
    const s = store(); s.grant(input, "inbox");
    const nested = join(input, "nested"); mkdirSync(nested);
    expect(() => s.grant(input, "workspace")).toThrow();
    expect(() => s.grant(nested, "workspace")).toThrow();
  });
  it("accepts separate inbox and workspace roots", () => {
    const s = store(); s.grant(input, "inbox"); s.grant(output, "workspace");
    expect(s.list()).toHaveLength(2);
  });
  it("rejects protected overlap and drive roots", () => {
    mkdirSync(join(base, "config"));
    expect(() => store().grant(base, "workspace")).toThrow();
    expect(() => inspectDirectory(join(base, "..", "..", "..", "..", "..", ".."))).toThrow();
  });
  it("checks path boundaries rather than prefixes", () => {
    expect(isWithin(input, join(input, "a"))).toBe(true);
    expect(isWithin(input, input + "-other")).toBe(false);
    expect(isWithin(input, join(input, "..", "projects"))).toBe(false);
  });
  it("rejects a symlink or junction root", () => {
    const alias = join(base, "alias"); symlinkSync(input, alias, process.platform === "win32" ? "junction" : "dir");
    expect(() => store().grant(alias, "inbox")).toThrow();
  });
  it("stops when granted directory disappears", () => {
    const runtime = new AgentRuntime(store(), true);
    runtime.grant(input, "inbox"); runtime.setRunning(true);
    renameSync(input, join(base, "old-inbox"));
    expect(runtime.snapshot().state).toBe("stopped");
    expect(runtime.snapshot().roots[0]?.available).toBe(false);
  });
  it("rejects a replaced directory even at the same path", () => {
    const s = store(); s.grant(input, "inbox");
    renameSync(input, join(base, "original")); mkdirSync(input);
    expect(s.list()[0]?.available).toBe(false);
  });
  it("revocation persists and stops runtime", () => {
    const runtime = new AgentRuntime(store(), true);
    const grant = runtime.grant(input, "inbox").roots[0]!;
    runtime.setRunning(true);
    expect(runtime.revoke(grant.id).state).toBe("stopped");
    expect(store().list()).toHaveLength(0);
  });
  it("background preference persists but running never auto-resumes", () => {
    const runtime = new AgentRuntime(store(), true);
    runtime.grant(input, "inbox"); runtime.setKeepRunning(true); runtime.setRunning(true);
    const state = new AgentRuntime(store(), true).snapshot();
    expect(state.keepRunningOnClose).toBe(true);
    expect(state.state).toBe("stopped");
  });
  it("fails closed on malformed configuration", () => {
    mkdirSync(join(base, "config")); writeFileSync(config, "{broken");
    const s = store();
    expect(s.configError).toBe(true);
    expect(s.list()).toEqual([]);
    expect(() => s.grant(input, "inbox")).toThrow();
  });
});
