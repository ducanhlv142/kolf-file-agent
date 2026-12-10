import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS, type KolfBridge } from "../shared/contracts";
const bridge: KolfBridge = Object.freeze({
  getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.health)
});
contextBridge.exposeInMainWorld("kolf", bridge);
