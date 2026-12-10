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
export type Fingerprint =
  | { state: "hashed"; sha256: string; attempts: number; hashedAt: string }
  | { state: "retry"; attempts: number; nextAttemptAt: number; reason: "io" }
  | { state: "failed"; attempts: number; reason: "io" | "changed" | "unsafe" | "too-large" };
export interface IntakeJob {
  id: string; rootId: string; name: string; size: number; signature: string; detectedAt: string;
  state: "queued" | "missing" | "superseded";
  fingerprint?: Fingerprint;
  duplicateCount?: number;
}
export interface IntakeSnapshot {
  running: boolean; inboxCount: number; lastScanAt: string | null; error: string | null;
  queued: number; missing: number; superseded: number; jobs: IntakeJob[];
  hashed: number; hashFailed: number; duplicateGroups: number; duplicateFiles: number;
}
export interface KolfBridge {
  getIntake(): Promise<IntakeSnapshot>;
  getHealth(): Promise<AppHealth>;
  getRuntime(): Promise<RuntimeSnapshot>;
  chooseRoot(role: RootRole): Promise<RuntimeSnapshot>;
  revokeRoot(id: string): Promise<RuntimeSnapshot>;
  setRunning(running: boolean): Promise<RuntimeSnapshot>;
  setKeepRunning(enabled: boolean): Promise<RuntimeSnapshot>;
}
export const IPC_CHANNELS = {
  intake: "kolf:intake:get", health: "kolf:app:health", runtime: "kolf:runtime:get",
  chooseRoot: "kolf:roots:choose", revokeRoot: "kolf:roots:revoke",
  setRunning: "kolf:runtime:set", setKeepRunning: "kolf:runtime:background"
} as const;
