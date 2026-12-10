import type { RootRole, RuntimeSnapshot, IntakeSnapshot } from "../../shared/contracts";
import type { RootStore } from "./root-store";
import type { IntakeQueue } from "../intake/queue";
import { IntakeWatcher } from "../intake/watcher";
import { HashRunner } from "../intake/hash-runner";

export class AgentRuntime {
  private running = false;
  private readonly watcher?: IntakeWatcher;
  private readonly hasher?: HashRunner;
  constructor(private readonly store: RootStore, private readonly backgroundSupported: boolean,
    private readonly queue?: IntakeQueue) {
    if (queue) {
      this.watcher = new IntakeWatcher(queue, () => store.list(), () => this.stop(), id => store.isAvailable(id));
      this.hasher = new HashRunner(queue, () => store.list(), id => store.isAvailable(id), () => this.stop());
    }
  }
  private stop(): void { this.running = false; this.watcher?.stop(); this.hasher?.stop(); }
  snapshot(): RuntimeSnapshot {
    const roots = this.store.list();
    if (this.store.configError || roots.length === 0 || roots.some(r => !r.available) || this.queue?.configError) this.stop();
    return {
      state: this.running ? "running" : "stopped", roots,
      keepRunningOnClose: this.backgroundSupported && this.store.keepRunningOnClose,
      backgroundSupported: this.backgroundSupported, configError: this.store.configError
    };
  }
  intake(): IntakeSnapshot {
    const state = this.snapshot();
    const ids = new Set(state.roots.filter(r => r.role === "inbox").map(r => r.id));
    const jobs = this.queue?.list(ids) ?? [];
    const availableIds = new Set(state.roots.filter(r => r.role === "inbox" && r.available).map(r => r.id));
    const active = jobs.filter(j => j.state === "queued" && availableIds.has(j.rootId));
    const hashes = new Map<string, number>();
    for (const j of active) if (j.fingerprint?.state === "hashed") {
      const hash = j.fingerprint.sha256; hashes.set(hash, (hashes.get(hash) ?? 0) + 1);
    }
    return {
      running: state.state === "running",
      inboxCount: ids.size,
      lastScanAt: this.watcher?.lastScanAt ?? null,
      error: this.queue?.configError ? "Invalid intake configuration" : this.watcher?.error ?? this.hasher?.error ?? null,
      queued: jobs.filter(j => j.state === "queued").length,
      missing: jobs.filter(j => j.state === "missing").length,
      superseded: jobs.filter(j => j.state === "superseded").length,
      hashed: active.filter(j => j.fingerprint?.state === "hashed").length,
      hashFailed: active.filter(j => j.fingerprint?.state === "failed").length,
      duplicateGroups: [...hashes.values()].filter(n => n > 1).length,
      duplicateFiles: [...hashes.values()].filter(n => n > 1).reduce((sum,n) => sum+n,0),
      jobs: jobs.slice(-200).reverse().map(j => ({
        ...j, duplicateCount: j.state === "queued" && availableIds.has(j.rootId) && j.fingerprint?.state === "hashed" ? (hashes.get(j.fingerprint.sha256) ?? 1) - 1 : 0
      }))
    };
  }
  grant(path: string, role: RootRole): RuntimeSnapshot {
    this.stop(); this.store.grant(path, role);
    return this.snapshot();
  }
  revoke(id: string): RuntimeSnapshot {
    this.stop(); this.store.revoke(id);
    this.queue?.revoke(id);
    return this.snapshot();
  }
  setRunning(value: boolean): RuntimeSnapshot {
    if (!value) { this.stop(); return this.snapshot(); }
    const state = this.snapshot();
    if (state.configError || state.roots.length === 0 || state.roots.some(r => !r.available) || this.queue?.configError)
      throw new Error("Valid grants and intact local configuration are required");
    if (this.watcher && !state.roots.some(r => r.role === "inbox")) throw new Error("Choose at least one inbox");
    this.running = true;
    try { this.watcher?.start(); } catch (error) { this.stop(); throw error; }
    if (this.watcher?.error) { this.stop(); throw new Error(this.watcher.error); }
    this.hasher?.start();
    return this.snapshot();
  }
  setKeepRunning(value: boolean): RuntimeSnapshot {
    if (value && !this.backgroundSupported) throw new Error("Background mode is not supported on this platform");
    this.store.setKeepRunning(value);
    return this.snapshot();
  }
}
