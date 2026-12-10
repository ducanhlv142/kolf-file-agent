export interface AppHealth { status: "ok"; version: string; platform: string; }
export type RootRole = "inbox" | "workspace";
export interface RootGrant { id: string; path: string; role: RootRole; grantedAt: string; }
export interface RootView extends RootGrant { available: boolean; }
export interface RuntimeSnapshot {
  state: "stopped" | "running";
  roots: RootView[];
  keepRunningOnClose: boolean;
  backgroundSupported: boolean;
  configError: boolean;
}
export interface KolfBridge {
  getHealth(): Promise<AppHealth>;
  getRuntime(): Promise<RuntimeSnapshot>;
  chooseRoot(role: RootRole): Promise<RuntimeSnapshot>;
  revokeRoot(id: string): Promise<RuntimeSnapshot>;
  setRunning(running: boolean): Promise<RuntimeSnapshot>;
  setKeepRunning(enabled: boolean): Promise<RuntimeSnapshot>;
}
export const IPC_CHANNELS = {
  health: "kolf:app:health", runtime: "kolf:runtime:get",
  chooseRoot: "kolf:roots:choose", revokeRoot: "kolf:roots:revoke",
  setRunning: "kolf:runtime:set", setKeepRunning: "kolf:runtime:background"
} as const;
