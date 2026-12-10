import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS, type KolfBridge, type RootRole, type ProjectDraft, type ProjectTemplate, type SearchResponse, type ProviderConfigInput, type ProviderId, type ProviderStatus, type ProviderTestResult, type RouterConfigInput, type RouterSnapshot, type RoutePreviewInput, type RoutePreview, type RoutedGenerateResult, type ClassificationRunResult, type TaskProfile, type ReviewInput } from "../shared/contracts";
const bridge: KolfBridge = Object.freeze({
  previewFolderPlan: (jobId:string,projectId:string,folder?:string) => ipcRenderer.invoke(IPC_CHANNELS.previewFolderPlan,jobId,projectId,folder),
  submitReview: (input:ReviewInput)=>ipcRenderer.invoke(IPC_CHANNELS.submitReview,input),
  listReviews: ()=>ipcRenderer.invoke(IPC_CHANNELS.listReviews),
  forgetReview: (id:string)=>ipcRenderer.invoke(IPC_CHANNELS.forgetReview,id),
  getRouterSnapshot: (): Promise<RouterSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.router),
  saveRouterConfig: (input: RouterConfigInput): Promise<RouterSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.saveRouter, input),
  previewRoutedRequest: (input: RoutePreviewInput): Promise<RoutePreview> => ipcRenderer.invoke(IPC_CHANNELS.previewRoute, input),
  generateRoutedRequest: (input: RoutePreviewInput): Promise<RoutedGenerateResult> => ipcRenderer.invoke(IPC_CHANNELS.generateRoute, input),
  classifyDocument: (jobId: string, profile: TaskProfile): Promise<ClassificationRunResult> => ipcRenderer.invoke(IPC_CHANNELS.classifyDocument, jobId, profile),
  listProviderConfigs: (): Promise<ProviderStatus[]> => ipcRenderer.invoke(IPC_CHANNELS.providers),
  saveProviderConfig: (input: ProviderConfigInput): Promise<ProviderStatus[]> => ipcRenderer.invoke(IPC_CHANNELS.saveProvider, input),
  testProviderConnection: (providerId: ProviderId): Promise<ProviderTestResult> => ipcRenderer.invoke(IPC_CHANNELS.testProvider, providerId),
  removeProviderConfig: (providerId: ProviderId): Promise<ProviderStatus[]> => ipcRenderer.invoke(IPC_CHANNELS.removeProvider, providerId),
  searchDocuments: (query: string, limit?: number): Promise<SearchResponse> => ipcRenderer.invoke(IPC_CHANNELS.search, query, limit),
  listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.projects),
  projectTemplate: (template: ProjectTemplate) => ipcRenderer.invoke(IPC_CHANNELS.projectTemplate, template),
  createProject: (draft: ProjectDraft) => ipcRenderer.invoke(IPC_CHANNELS.createProject, draft),
  updateProject: (id: string, revision: number, draft: ProjectDraft) => ipcRenderer.invoke(IPC_CHANNELS.updateProject, id, revision, draft),
  archiveProject: (id: string, revision: number, archived: boolean) => ipcRenderer.invoke(IPC_CHANNELS.archiveProject, id, revision, archived),
  getDocument: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.document, id),
  getIntake: () => ipcRenderer.invoke(IPC_CHANNELS.intake),
  getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.health),
  getRuntime: () => ipcRenderer.invoke(IPC_CHANNELS.runtime),
  chooseRoot: (role: RootRole) => ipcRenderer.invoke(IPC_CHANNELS.chooseRoot, role),
  revokeRoot: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.revokeRoot, id),
  setRunning: (running: boolean) => ipcRenderer.invoke(IPC_CHANNELS.setRunning, running),
  setKeepRunning: (enabled: boolean) => ipcRenderer.invoke(IPC_CHANNELS.setKeepRunning, enabled)
});
contextBridge.exposeInMainWorld("kolf", bridge);
