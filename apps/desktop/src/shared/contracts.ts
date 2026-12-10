export interface AppHealth {
  status: "ok";
  version: string;
  platform: string;
}
export interface KolfBridge {
  getHealth(): Promise<AppHealth>;
}
export const IPC_CHANNELS = { health: "kolf:app:health" } as const;
