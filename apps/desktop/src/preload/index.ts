import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS, type KolfBridge, type RootRole } from "../shared/contracts";
const bridge: KolfBridge = Object.freeze({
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
