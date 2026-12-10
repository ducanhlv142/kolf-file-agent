import { app, BrowserWindow, ipcMain, session } from "electron";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { IPC_CHANNELS, type AppHealth } from "../shared/contracts";
import { isTrustedRendererUrl } from "../shared/security";

const here = fileURLToPath(new URL(".", import.meta.url));
const htmlPath = join(here, "../renderer/index.html");
const expectedUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
  ? new URL(process.env.ELECTRON_RENDERER_URL).href
  : pathToFileURL(htmlPath).href;
let mainWindow: BrowserWindow | null = null;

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
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => { if (mainWindow === win) mainWindow = null; });
  const load = expectedUrl.startsWith("file:") ? win.loadFile(htmlPath) : win.loadURL(expectedUrl);
  void load.catch((error: unknown) => { console.error("Renderer load failed", error); app.quit(); });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  void app.whenReady().then(() => {
    app.setAppUserModelId("com.kolf.fileagent");
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.on("will-download", (event) => event.preventDefault());
    ipcMain.handle(IPC_CHANNELS.health, (event): AppHealth => {
      const frame = event.senderFrame;
      if (!mainWindow || event.sender !== mainWindow.webContents ||
          !frame || frame !== event.sender.mainFrame ||
          !isTrustedRendererUrl(frame.url, expectedUrl)) {
        throw new Error("Untrusted IPC sender");
      }
      return { status: "ok", version: app.getVersion(), platform: process.platform };
    });
    createWindow();
    app.on("activate", () => { if (!mainWindow) createWindow(); });
  }).catch((error: unknown) => { console.error("Startup failed", error); app.quit(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
