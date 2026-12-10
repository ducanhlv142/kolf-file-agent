import type { RootRole, RuntimeSnapshot, IntakeSnapshot } from "../../shared/contracts";
import type { RootStore } from "./root-store";
import type { IntakeQueue } from "../intake/queue";
import { IntakeWatcher } from "../intake/watcher";

export class AgentRuntime {
  private running = false;
  private readonly watcher?: IntakeWatcher;
  constructor(private readonly store: RootStore, private readonly backgroundSupported: boolean,
    private readonly queue?: IntakeQueue) {
    if (queue) this.watcher = new IntakeWatcher(queue, () => store.list(), () => { this.running = false; }, id => store.isAvailable(id));
  }
  private stop(): void { this.running = false; this.watcher?.stop(); }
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
    return {
      running: state.state === "running",
      inboxCount: ids.size,
      lastScanAt: this.watcher?.lastScanAt ?? null,
      error: this.queue?.configError ? "Invalid intake configuration" : this.watcher?.error ?? null,
      queued: jobs.filter(j => j.state === "queued").length,
      missing: jobs.filter(j => j.state === "missing").length,
      superseded: jobs.filter(j => j.state === "superseded").length,
      jobs: jobs.slice(-200).reverse()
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
    return this.snapshot();
  }
  setKeepRunning(value: boolean): RuntimeSnapshot {
    if (value && !this.backgroundSupported) throw new Error("Background mode is not supported on this platform");
    this.store.setKeepRunning(value);
    return this.snapshot();
  }
}
