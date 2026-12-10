import type { RootRole, RuntimeSnapshot } from "../../shared/contracts";
import type { RootStore } from "./root-store";

// M02 lifecycle only: running is readiness, not a file watcher or file executor.
export class AgentRuntime {
  private running = false;
  constructor(private readonly store: RootStore, private readonly backgroundSupported: boolean) {}
  snapshot(): RuntimeSnapshot {
    const roots = this.store.list();
    if (this.store.configError || roots.length === 0 || roots.some(r => !r.available)) this.running = false;
    return {
      state: this.running ? "running" : "stopped", roots,
      keepRunningOnClose: this.backgroundSupported && this.store.keepRunningOnClose,
      backgroundSupported: this.backgroundSupported, configError: this.store.configError
    };
  }
  grant(path: string, role: RootRole): RuntimeSnapshot {
    this.store.grant(path, role);
    this.running = false;
    return this.snapshot();
  }
  revoke(id: string): RuntimeSnapshot {
    this.store.revoke(id);
    this.running = false;
    return this.snapshot();
  }
  setRunning(value: boolean): RuntimeSnapshot {
    if (value) {
      const state = this.snapshot();
      if (state.configError || state.roots.length === 0 || state.roots.some(r => !r.available)) throw new Error("At least one valid grant and no unavailable roots are required");
    }
    this.running = value;
    return this.snapshot();
  }
  setKeepRunning(value: boolean): RuntimeSnapshot {
    if (value && !this.backgroundSupported) throw new Error("Background mode is not supported on this platform");
    this.store.setKeepRunning(value);
    return this.snapshot();
  }
}
