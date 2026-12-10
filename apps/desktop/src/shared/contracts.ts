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
export type DocumentFormat = "docx" | "xlsx" | "pptx" | "pdf" | "txt" | "csv" | "markdown" | "image" | "unknown";
export type DocumentState = "ok" | "partial" | "unsupported" | "encrypted" | "error";
export interface ParsedDocument {
  format: DocumentFormat; state: DocumentState; text: string; headings: string[];
  units: { label: string; kind: "document" | "page" | "sheet" | "slide"; start: number; end: number }[];
  warnings: string[];
}
export interface DocumentSummary {
  format: DocumentFormat; state: DocumentState; sha256: string; parserVersion: number;
  chars: number; unitCount: number; warnings: string[]; extractedAt: string;
}
export interface IntakeJob {
  id: string; rootId: string; name: string; size: number; signature: string; detectedAt: string;
  state: "queued" | "missing" | "superseded";
  fingerprint?: Fingerprint;
  document?: DocumentSummary;
  duplicateCount?: number;
}
export interface IntakeSnapshot {
  running: boolean; inboxCount: number; lastScanAt: string | null; error: string | null;
  queued: number; missing: number; superseded: number; jobs: IntakeJob[];
  parsed: number; parsePartial: number; parseFailed: number; parseUnsupported: number;
  hashed: number; hashFailed: number; duplicateGroups: number; duplicateFiles: number;
}
export interface KolfBridge {
  getDocument(id: string): Promise<ParsedDocument>;
  getIntake(): Promise<IntakeSnapshot>;
  getHealth(): Promise<AppHealth>;
  getRuntime(): Promise<RuntimeSnapshot>;
  chooseRoot(role: RootRole): Promise<RuntimeSnapshot>;
  revokeRoot(id: string): Promise<RuntimeSnapshot>;
  setRunning(running: boolean): Promise<RuntimeSnapshot>;
  setKeepRunning(enabled: boolean): Promise<RuntimeSnapshot>;
}
export const IPC_CHANNELS = {
  document: "kolf:document:get", intake: "kolf:intake:get", health: "kolf:app:health", runtime: "kolf:runtime:get",
  chooseRoot: "kolf:roots:choose", revokeRoot: "kolf:roots:revoke",
  setRunning: "kolf:runtime:set", setKeepRunning: "kolf:runtime:background"
} as const;
