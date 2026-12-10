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
export type ProjectTemplate = "general" | "engineering" | "software";
export interface ProjectDraft {
  name: string; rootId: string; folderName: string; description: string;
  aliases: string[]; keywords: string[]; folders: string[];
}
export interface ProjectRecord extends ProjectDraft {
  id: string; archived: boolean; createdAt: string; updatedAt: string; revision: number;
}
export interface ProjectView extends ProjectRecord {
  workspacePath: string | null; workspaceAvailable: boolean;
}
export interface ProjectCandidate { projectId:string; name:string; folderName:string; score:number; reasons:string[]; }
export interface SearchHit { jobId:string; rootId:string; fileName:string; section:string; format:DocumentFormat; state:DocumentState; sha256:string; excerpt:string; projectCandidates:ProjectCandidate[]; }
export interface SearchResponse { query:string; results:SearchHit[]; indexedDocuments:number; indexedChunks:number; lastIndexedAt:string|null; indexing:boolean; error:string|null; }
export type ProviderId = "openai" | "anthropic" | "ollama";
export interface ProviderConfigInput {
  providerId: ProviderId; model: string; enabled: boolean; cloudConsent: boolean;
  apiKey?: string; baseUrl?: string;
}
export interface ProviderStatus {
  providerId: ProviderId; model: string; enabled: boolean; cloudConsent: boolean;
  configured: boolean; apiKeyConfigured: boolean; baseUrl: string | null; updatedAt: string;
}
export interface ProviderTestResult {
  providerId: ProviderId; ok: boolean; message: string; models: string[];
  selectedModelAvailable: boolean | null; checkedAt: string;
}
export interface KolfBridge {
  listProviderConfigs(): Promise<ProviderStatus[]>;
  saveProviderConfig(input: ProviderConfigInput): Promise<ProviderStatus[]>;
  testProviderConnection(providerId: ProviderId): Promise<ProviderTestResult>;
  removeProviderConfig(providerId: ProviderId): Promise<ProviderStatus[]>;
  searchDocuments(query:string,limit?:number):Promise<SearchResponse>;
  listProjects(): Promise<ProjectView[]>;
  projectTemplate(template: ProjectTemplate): Promise<string[]>;
  createProject(draft: ProjectDraft): Promise<ProjectRecord>;
  updateProject(id: string, revision: number, draft: ProjectDraft): Promise<ProjectRecord>;
  archiveProject(id: string, revision: number, archived: boolean): Promise<ProjectRecord>;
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
  providers: "kolf:providers:list", saveProvider: "kolf:providers:save",
  testProvider: "kolf:providers:test", removeProvider: "kolf:providers:remove",
  search: "kolf:search:documents", projects: "kolf:projects:list", projectTemplate: "kolf:projects:template",
  createProject: "kolf:projects:create", updateProject: "kolf:projects:update", archiveProject: "kolf:projects:archive",
  document: "kolf:document:get", intake: "kolf:intake:get", health: "kolf:app:health", runtime: "kolf:runtime:get",
  chooseRoot: "kolf:roots:choose", revokeRoot: "kolf:roots:revoke",
  setRunning: "kolf:runtime:set", setKeepRunning: "kolf:runtime:background"
} as const;
