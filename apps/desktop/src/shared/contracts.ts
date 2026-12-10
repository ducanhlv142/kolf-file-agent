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
export type DocumentCategory = "contract" | "report" | "drawing" | "invoice" | "meeting_minutes" | "technical_specification" | "correspondence" | "presentation" | "spreadsheet" | "source_code" | "manual" | "other" | "unknown";
export interface ClassificationEvidence { field: "document_type" | "title" | "date" | "version" | "project" | "topic"; quote: string; }
export interface ClassifiedProjectCandidate { projectId: string; name: string; confidence: number; reason: string; evidence: string[]; }
export interface DocumentClassification {
  jobId: string; rootId: string; sourceSha256: string; classifiedAt: string;
  profile: TaskProfile; providerId: ProviderId; model: string;
  documentType: DocumentCategory; title: string; summary: string;
  documentDate: string | null; versionLabel: string | null; topics: string[];
  projectCandidates: ClassifiedProjectCandidate[]; suggestedNewProject: string | null;
  confidence: number; evidence: ClassificationEvidence[]; warnings: string[];
  inputTokens: number; outputTokens: number; costUsd: number;
}
export interface ClassificationRunResult { classification: DocumentClassification; route: RoutePreview; usage: RouterUsageEntry; }
export interface IntakeJob {
  id: string; rootId: string; name: string; size: number; signature: string; detectedAt: string;
  state: "queued" | "missing" | "superseded";
  fingerprint?: Fingerprint;
  document?: DocumentSummary;
  duplicateCount?: number;
  classification?: DocumentClassification;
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
export type TaskProfile = "local" | "standard" | "complex";
export interface ModelPricingInput { providerId: "openai" | "anthropic"; model: string; inputUsdPerMillion: number; outputUsdPerMillion: number; }
export interface RouterConfigInput { dailyBudgetUsd: number; monthlyBudgetUsd: number; routes: Record<TaskProfile, ProviderId>; pricing: ModelPricingInput[]; }
export interface RouterUsageEntry { id: string; createdAt: string; profile: TaskProfile; providerId: ProviderId; model: string; inputTokens: number; outputTokens: number; costUsd: number; costSource: "provider" | "estimate" | "local"; status: "succeeded" | "failed-unknown"; latencyMs: number; }
export interface RouterUsageSummary { dailySpentUsd: number; monthlySpentUsd: number; dailyRemainingUsd: number; monthlyRemainingUsd: number; entries: RouterUsageEntry[]; }
export interface RouterSnapshot { config: RouterConfigInput; usage: RouterUsageSummary; }
export interface RoutePreviewInput { profile: TaskProfile; userPrompt: string; systemPrompt?: string; maxOutputTokens?: number; jsonSchema?: Record<string, unknown>; }
export interface RoutePreview { profile: TaskProfile; providerId: ProviderId; model: string; allowed: boolean; blockReason: string | null; estimatedInputTokens: number; maxOutputTokens: number; estimatedCostUsd: number; preflightCostUsd: number; dailySpentUsd: number; monthlySpentUsd: number; dailyBudgetUsd: number; monthlyBudgetUsd: number; }
export interface RoutedGenerateResult { preview: RoutePreview; response: { providerId: ProviderId; model: string; text: string; usage: { inputTokens?: number; outputTokens?: number }; latencyMs: number }; usage: RouterUsageEntry; }
export interface FolderPlan {
  id:string; createdAt:string; jobId:string; sourceRootId:string; sourceSha256:string; sourceSignature:string;
  classificationAt:string; projectId:string; projectName:string; projectRevision:number; workspaceRootId:string;
  relativeDestination:string; folders:{relativePath:string;state:"exists"|"would-create"|"blocked"}[];
  folderReason:"template"|"category-default"; status:"review-required"|"blocked"; warnings:string[]; mode:"dry-run";
}
export interface PlanPolicyDecision {
  policyVersion:string; disposition:"auto-candidate"|"review-required"|"hold"|"blocked"; reasons:string[];
  effectiveConfidence:number; documentConfidence:number; projectConfidence:number|null;
  independentScore:number; competingScore:number; duplicateCount:number;
  executionAllowed:false; approvalRequired:boolean; calibrated:false;
}
export interface EvaluatedFolderPlan extends FolderPlan { policy:PlanPolicyDecision; documentCategory:DocumentCategory; }
export type ReviewAction = "approve" | "reject";
export interface ReviewRecord {
  id:string; planId:string; decidedAt:string; action:ReviewAction; remember:boolean;
  jobId:string; sourceRootId:string; sourceSha256:string; classificationAt:string;
  projectId:string; projectName:string; projectRevision:number; workspaceRootId:string;
  documentCategory:DocumentCategory; relativeDestination:string; folder:string;
  disposition:PlanPolicyDecision["disposition"]; policyVersion:string; executionAllowed:false;
}
export interface ReviewHint { folder:string; count:number; }
export interface ReviewPreview extends EvaluatedFolderPlan { hints:ReviewHint[]; }
export interface ReviewInput { planId:string; action:ReviewAction; remember:boolean; }
export interface AccountSnapshot {
  mode:"local"; installationId:string; displayName:string; issuerConfigured:boolean;
  licenseStatus:"issuer-unconfigured"|"none"|"valid"|"expired"|"invalid";
  license:{licenseId:string;accountId:string;expiresAt:string;features:("team-sync"|"managed-account")[]}|null;
  cloudAuthenticated:false;cloudAvailable:false;
}
export interface KolfBridge {
  getAccount():Promise<AccountSnapshot>;
  updateLocalProfile(displayName:string):Promise<AccountSnapshot>;
  importLicense(token:string):Promise<AccountSnapshot>;
  clearLicense():Promise<AccountSnapshot>;
  previewFolderPlan(jobId:string,projectId:string,folder?:string):Promise<ReviewPreview>;
  submitReview(input:ReviewInput):Promise<ReviewRecord>;
  listReviews():Promise<ReviewRecord[]>;
  forgetReview(id:string):Promise<void>;
  getRouterSnapshot(): Promise<RouterSnapshot>;
  saveRouterConfig(input: RouterConfigInput): Promise<RouterSnapshot>;
  previewRoutedRequest(input: RoutePreviewInput): Promise<RoutePreview>;
  generateRoutedRequest(input: RoutePreviewInput): Promise<RoutedGenerateResult>;
  classifyDocument(jobId: string, profile: TaskProfile): Promise<ClassificationRunResult>;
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
  account:"kolf:account:get", updateLocalProfile:"kolf:account:profile", importLicense:"kolf:account:license", clearLicense:"kolf:account:clear-license",
  previewFolderPlan: "kolf:planning:preview", submitReview:"kolf:review:submit", listReviews:"kolf:review:list", forgetReview:"kolf:review:forget",
  router: "kolf:router:get", saveRouter: "kolf:router:save", previewRoute: "kolf:router:preview", generateRoute: "kolf:router:generate", classifyDocument: "kolf:classification:run",
  providers: "kolf:providers:list", saveProvider: "kolf:providers:save",
  testProvider: "kolf:providers:test", removeProvider: "kolf:providers:remove",
  search: "kolf:search:documents", projects: "kolf:projects:list", projectTemplate: "kolf:projects:template",
  createProject: "kolf:projects:create", updateProject: "kolf:projects:update", archiveProject: "kolf:projects:archive",
  document: "kolf:document:get", intake: "kolf:intake:get", health: "kolf:app:health", runtime: "kolf:runtime:get",
  chooseRoot: "kolf:roots:choose", revokeRoot: "kolf:roots:revoke",
  setRunning: "kolf:runtime:set", setKeepRunning: "kolf:runtime:background"
} as const;
