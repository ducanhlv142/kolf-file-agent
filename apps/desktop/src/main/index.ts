import { app, BrowserWindow, ipcMain, session, dialog, Tray, Menu, nativeImage, safeStorage, type IpcMainInvokeEvent } from "electron";
import { join, dirname } from "node:path";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseInWorker } from "./documents/worker-client";
import { fileURLToPath, pathToFileURL } from "node:url";
import { IPC_CHANNELS, type AppHealth, type RuntimeSnapshot, type IntakeSnapshot, type ParsedDocument } from "../shared/contracts";
import { isTrustedRendererUrl } from "../shared/security";
import { RootStore, isRole } from "./runtime/root-store";
import { AgentRuntime } from "./runtime/agent-runtime";
import { IntakeQueue } from "./intake/queue";
import { DocumentStore } from "./documents/document-store";
import { ProjectStore } from "./projects/project-store";
import { templateFolders } from "./projects/project-policy";
import { SearchIndex } from "./search/search-index";
import { ProviderStore } from "./providers/provider-store";
import { ProviderService } from "./providers/provider-service";
import { createProviderAdapters } from "./providers/adapters";
import type { ProviderId } from "../shared/contracts";
import { RouterStore } from "./providers/router-store";
import { RouterService } from "./providers/router-service";
import { ClassificationStore } from "./classification/classification-store";
import { ClassificationService } from "./classification/classification-service";
import { ReviewStore } from "./review/review-store";
import { ReviewService } from "./review/review-service";
import { AccountStore } from "./account/account-store";

// Packaged smoke is explicit and always uses a fresh OS temporary profile.
const packagedSmoke=app.isPackaged&&process.argv.includes("--kolf-packaged-smoke");
if(packagedSmoke){
  const profile=mkdtempSync(join(tmpdir(),"kolf-packaged-smoke-"));
  const sessionPath=join(profile,"session");mkdirSync(sessionPath);
  app.setPath("userData",profile);app.setPath("sessionData",sessionPath);
}
const here = fileURLToPath(new URL(".", import.meta.url));
const htmlPath = join(here, "../renderer/index.html");
const expectedUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
  ? new URL(process.env.ELECTRON_RENDERER_URL).href
  : pathToFileURL(htmlPath).href;
let mainWindow: BrowserWindow | null = null;
let runtime: AgentRuntime;
let tray: Tray | null = null;
let quitting = false;
let projects: ProjectStore | undefined;
let searchIndex: SearchIndex | undefined;
let providerService: ProviderService | undefined;
let routerService: RouterService | undefined;
let classificationService: ClassificationService | undefined;

function assertSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!mainWindow || event.sender !== mainWindow.webContents ||
      !frame || frame !== event.sender.mainFrame || !isTrustedRendererUrl(frame.url, expectedUrl)) {
    throw new Error("Untrusted IPC sender");
  }
}
function showWindow(): void {
  if (!mainWindow) createWindow();
  else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}
function makeTray(): Tray {
  // Native BGRA icon; no remote images or external assets.
  const pixels = Buffer.alloc(16 * 16 * 4);
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
    const i = (y * 16 + x) * 4;
    const k = (x >= 4 && x <= 5 && y >= 4 && y <= 11) || (x >= 6 && x <= 11 && (x - 6 === Math.abs(y - 7)));
    pixels[i] = k ? 255 : 217; pixels[i+1] = k ? 255 : 97; pixels[i+2] = k ? 255 : 113; pixels[i+3] = 255;
  }
  const item = new Tray(nativeImage.createFromBitmap(pixels, { width: 16, height: 16 }));
  item.setToolTip("KOLF File Agent");
  item.setContextMenu(Menu.buildFromTemplate([
    { label: "Mở KOLF", click: showWindow },
    { label: "Dừng agent", click: () => { runtime.setRunning(false); showWindow(); } },
    { type: "separator" },
    { label: "Thoát KOLF", click: () => app.quit() }
  ]));
  item.on("click", showWindow);
  return item;
}
function initializeRuntime(): void {
  const protectedPaths = [app.getPath("userData"), app.getAppPath(), dirname(process.execPath),
    process.env.SystemRoot, process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData
  ].filter((value): value is string => Boolean(value));
  const store = new RootStore(join(app.getPath("userData"), "runtime", "roots-v1.json"), protectedPaths);
  if (process.platform === "win32") {
    try { tray = makeTray(); } catch (error) { console.error("Tray unavailable", error); }
  }
  const queue = new IntakeQueue(join(app.getPath("userData"), "runtime", "intake-v1.json"));
  const documents = new DocumentStore(join(app.getPath("userData"), "runtime", "documents"));
  // Project metadata and full-text search remain local; neither mutates user files.
  try { projects = new ProjectStore(join(app.getPath("userData"), "runtime", "projects.sqlite"), () => store.list()); }
  catch (error) { console.error("Project registry unavailable", error); }
  try { searchIndex = new SearchIndex(join(app.getPath("userData"), "runtime", "search.sqlite")); }
  catch (error) { console.error("Search index unavailable", error); }
  let classificationStore: ClassificationStore | undefined;
  try { classificationStore = new ClassificationStore(join(app.getPath("userData"), "runtime", "classifications-v1.json")); }
  catch (error) { console.error("Classification history unavailable", error); }
  runtime = new AgentRuntime(store, tray !== null, queue, documents, searchIndex, () => projects?.list() ?? [], classificationStore);
  try {
    const providerStore = new ProviderStore(join(app.getPath("userData"), "runtime", "providers-v1.json"), safeStorage, process.platform);
    providerService = new ProviderService(providerStore, createProviderAdapters());
    const routerStore = new RouterStore(join(app.getPath("userData"), "runtime", "router-v1.json"));
    routerService = new RouterService(providerService, routerStore);
    if(classificationStore)classificationService = new ClassificationService(routerService,classificationStore,id=>runtime.classificationContext(id));
  } catch (error) { console.error("AI provider settings unavailable", error); }

  let account:AccountStore|undefined;
  // No production issuer is provisioned. Do not accept a key from IPC or environment.
  try{account=new AccountStore(join(app.getPath("userData"),"runtime","account-v1.json"));}
  catch(error){console.error("Local profile unavailable",error);}
  const localAccount=()=>{if(!account)throw new Error("Local profile unavailable");return account;};
  ipcMain.handle(IPC_CHANNELS.account,event=>{assertSender(event);return localAccount().snapshot();});
  ipcMain.handle(IPC_CHANNELS.updateLocalProfile,(event,name:unknown)=>{assertSender(event);return localAccount().updateDisplayName(name);});
  ipcMain.handle(IPC_CHANNELS.importLicense,(event,token:unknown)=>{assertSender(event);return localAccount().importLicense(token);});
  ipcMain.handle(IPC_CHANNELS.clearLicense,event=>{assertSender(event);return localAccount().clearLicense();});
  const router = () => { if (!routerService) throw new Error("AI router unavailable"); return routerService; };
  ipcMain.handle(IPC_CHANNELS.router, event => { assertSender(event); return router().snapshot(); });
  ipcMain.handle(IPC_CHANNELS.saveRouter, (event, input: unknown) => { assertSender(event); return router().saveConfig(input); });
  ipcMain.handle(IPC_CHANNELS.previewRoute, (event, input: unknown) => { assertSender(event); return router().preview(input); });
  ipcMain.handle(IPC_CHANNELS.generateRoute, async (event, input: unknown) => { assertSender(event); return router().generate(input); });
  const classifier = () => { if (!classificationService) throw new Error("AI classification unavailable; check local classification history and provider settings."); return classificationService; };
  ipcMain.handle(IPC_CHANNELS.classifyDocument, (event, id: unknown, profile: unknown) => {
    assertSender(event);
    if(typeof id!=="string"||id.length!==36)throw new Error("Invalid document ID");
    if(profile!=="local"&&profile!=="standard"&&profile!=="complex")throw new Error("Invalid AI task profile");
    return classifier().classify(id,profile);
  });
  let reviewService:ReviewService|undefined;
  try{
    const reviews=new ReviewStore(join(app.getPath("userData"),"runtime","reviews-v1.json"));
    reviewService=new ReviewService(reviews,(jobId,projectId,folder)=>runtime.previewFolderPlan(jobId,projectId,folder),
      ()=>new Set(store.list().filter(r=>r.available).map(r=>r.id)),
      (id,revision)=>projects?.list().find(p=>p.id===id&&p.revision===revision&&!p.archived&&p.workspaceAvailable)?.folders??[]);
  }catch(error){console.error("Review history unavailable",error);}
  const reviewer=()=>{if(!reviewService)throw new Error("Review history unavailable");return reviewService;};
  ipcMain.handle(IPC_CHANNELS.submitReview,(event,input:unknown)=>{assertSender(event);return reviewer().submit(input);});
  ipcMain.handle(IPC_CHANNELS.listReviews,event=>{assertSender(event);return reviewer().list();});
  ipcMain.handle(IPC_CHANNELS.forgetReview,(event,id:unknown)=>{assertSender(event);return reviewer().forget(id);});
  ipcMain.handle(IPC_CHANNELS.previewFolderPlan,(event,jobId:unknown,projectId:unknown,folder:unknown)=>{
    assertSender(event);
    if(typeof jobId!=="string"||jobId.length!==36||typeof projectId!=="string"||projectId.length!==36)throw new Error("Invalid planning request");
    if(folder!==undefined&&typeof folder!=="string")throw new Error("Invalid folder choice");
    return reviewer().preview(jobId,projectId,folder);
  });
  const registry = () => {
    if (!projects) throw new Error("Project registry unavailable");
    return projects;
  };
  const providers = () => { if (!providerService) throw new Error("AI provider settings unavailable"); return providerService; };
  ipcMain.handle(IPC_CHANNELS.providers, event => { assertSender(event); return providers().list(); });
  ipcMain.handle(IPC_CHANNELS.saveProvider, async (event, input: unknown) => { assertSender(event); return providers().save(input); });
  ipcMain.handle(IPC_CHANNELS.testProvider, async (event, id: unknown) => {
    assertSender(event);
    if (id !== "openai" && id !== "anthropic" && id !== "ollama") throw new Error("Unknown AI provider");
    return providers().testConnection(id as ProviderId);
  });
  ipcMain.handle(IPC_CHANNELS.removeProvider, (event, id: unknown) => {
    assertSender(event);
    if (id !== "openai" && id !== "anthropic" && id !== "ollama") throw new Error("Unknown AI provider");
    return providers().remove(id as ProviderId);
  });
  ipcMain.handle(IPC_CHANNELS.search, (event, query: unknown, limit: unknown) => {
    assertSender(event);
    if(typeof query!=="string")throw new Error("Invalid search query");
    return runtime.search(query,limit===undefined?20:limit as number);
  });
  ipcMain.handle(IPC_CHANNELS.projects, event => { assertSender(event); return registry().list(); });
  ipcMain.handle(IPC_CHANNELS.projectTemplate, (event, template: unknown) => {
    assertSender(event);
    if (template !== "general" && template !== "engineering" && template !== "software") throw new Error("Unknown template");
    return templateFolders(template);
  });
  ipcMain.handle(IPC_CHANNELS.createProject, (event, draft: unknown) => { assertSender(event); return registry().create(draft); });
  ipcMain.handle(IPC_CHANNELS.updateProject, (event, id: unknown, revision: unknown, draft: unknown) => {
    assertSender(event); if(typeof id !== "string") throw new Error("Invalid project ID");
    return registry().update(id, revision, draft);
  });
  ipcMain.handle(IPC_CHANNELS.archiveProject, (event, id: unknown, revision: unknown, archived: unknown) => {
    assertSender(event); if(typeof id !== "string") throw new Error("Invalid project ID");
    return registry().setArchived(id, revision, archived);
  });
  ipcMain.handle(IPC_CHANNELS.document, (event, id: unknown): ParsedDocument => {
    assertSender(event);
    if (typeof id !== "string" || id.length !== 36) throw new Error("Invalid job ID");
    return runtime.document(id);
  });
  ipcMain.handle(IPC_CHANNELS.intake, (event): IntakeSnapshot => { assertSender(event); return runtime.intake(); });
  ipcMain.handle(IPC_CHANNELS.runtime, (event): RuntimeSnapshot => {
    assertSender(event); return runtime.snapshot();
  });
  ipcMain.handle(IPC_CHANNELS.chooseRoot, async (event, role: unknown): Promise<RuntimeSnapshot> => {
    assertSender(event);
    if (!isRole(role) || !mainWindow) throw new Error("Invalid root role");
    const owner = mainWindow;
    const result = await dialog.showOpenDialog(owner, {
      title: role === "inbox" ? "Chọn thư mục tiếp nhận" : "Chọn thư mục dự án",
      properties: ["openDirectory"]
    });
    assertSender(event);
    if (result.canceled || !result.filePaths[0]) return runtime.snapshot();
    return runtime.grant(result.filePaths[0], role);
  });
  ipcMain.handle(IPC_CHANNELS.revokeRoot, (event, id: unknown): RuntimeSnapshot => {
    assertSender(event);
    if (typeof id !== "string" || id.length > 100) throw new Error("Invalid root ID");
    const result=runtime.revoke(id);
    reviewService?.revoke(id);
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.setRunning, (event, running: unknown): RuntimeSnapshot => {
    assertSender(event);
    if (typeof running !== "boolean") throw new Error("Invalid runtime state");
    return runtime.setRunning(running);
  });
  ipcMain.handle(IPC_CHANNELS.setKeepRunning, (event, enabled: unknown): RuntimeSnapshot => {
    assertSender(event);
    if (typeof enabled !== "boolean") throw new Error("Invalid background setting");
    return runtime.setKeepRunning(enabled);
  });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 850, minHeight: 600,
    title: "KOLF File Agent", backgroundColor: "#111827", show: false,
    webPreferences: {
      preload: join(here, "../preload/index.cjs"),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false
    }
  });
  mainWindow = win;
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.on("will-redirect", (event) => event.preventDefault());
  win.webContents.on("will-attach-webview", (event) => event.preventDefault());
  win.once("ready-to-show", () => {if(!packagedSmoke)win.show();});
  win.on("close", (event) => {
    if (!quitting && tray && runtime.snapshot().keepRunningOnClose && runtime.snapshot().state === "running") {
      event.preventDefault(); win.hide();
    }
  });
  win.on("closed", () => { if (mainWindow === win) mainWindow = null; });
  const load = expectedUrl.startsWith("file:") ? win.loadFile(htmlPath) : win.loadURL(expectedUrl);
  void load.then(async()=>{
    if(!packagedSmoke)return;
    // Check actual packaged renderer, preload bridge, SQLite and isolated runtime.
    const passed:unknown=await win.webContents.executeJavaScript(`
      (async()=>{
        for(let i=0;i<30&&!document.getElementById("root")?.textContent?.trim();i++)
          await new Promise(resolve=>setTimeout(resolve,100));
        const api=window.kolf;
        if(!api||!document.getElementById("root")?.textContent?.trim()||typeof window.require!=="undefined")return false;
        const [health,runtime,projects,account,reviews]=await Promise.all([api.getHealth(),api.getRuntime(),api.listProjects(),api.getAccount(),api.listReviews()]);
        return health.status==="ok"&&health.platform==="win32"&&runtime.state==="stopped"&&!runtime.configError&&runtime.roots.length===0&&projects.length===0&&account.mode==="local"&&!account.cloudAvailable&&reviews.length===0;
      })()
    `);
    if(passed!==true)throw new Error("Packaged renderer/IPC smoke failed");
    const parsed=await parseInWorker("smoke.txt",new TextEncoder().encode("KOLF packaged worker"),()=>true);
    if(parsed.state!=="ok"||parsed.text!=="KOLF packaged worker")throw new Error("Packaged parser smoke failed");
    if(!searchIndex||!projects)throw new Error("Packaged SQLite initialization failed");
    runtime.setRunning(false);projects.close();projects=undefined;searchIndex.close();searchIndex=undefined;
    app.exit(0);
  }).catch((error:unknown)=>{console.error("Renderer load or smoke failed",error);if(packagedSmoke)app.exit(1);else app.quit();});
}

if(packagedSmoke)setTimeout(()=>app.exit(1),45000).unref();
if (!app.requestSingleInstanceLock()) {
  if(packagedSmoke)app.exit(1);else app.quit();
} else {
  app.on("second-instance", () => { if (mainWindow) showWindow(); });
  app.on("before-quit", () => { quitting = true; runtime?.setRunning(false); projects?.close(); projects = undefined; searchIndex?.close(); searchIndex = undefined; tray?.destroy(); tray = null; });
  void app.whenReady().then(() => {
    app.setAppUserModelId("com.kolf.fileagent");
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.on("will-download", (event) => event.preventDefault());
    ipcMain.handle(IPC_CHANNELS.health, (event): AppHealth => {
      assertSender(event);
      return { status: "ok", version: app.getVersion(), platform: process.platform };
    });
    initializeRuntime();
    createWindow();
    app.on("activate", () => { if (!mainWindow) createWindow(); });
  }).catch((error: unknown) => { console.error("Startup failed", error); if(packagedSmoke)app.exit(1);else app.quit(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
