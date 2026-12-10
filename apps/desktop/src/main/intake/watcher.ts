import { lstatSync, opendirSync, type Stats } from "node:fs";
import { join } from "node:path";
import type { RootView } from "../../shared/contracts";
import { isWithin } from "../runtime/root-policy";
import { IntakeQueue, type Observation } from "./queue";

export const SCAN_INTERVAL_MS = 3000;
export const STABILITY_MS = 6000;
const MAX_ENTRIES = 5000;
const MAX_INBOXES = 10;

export function isCandidate(name: string): boolean {
  return name.length > 0 && name.length <= 255 && !/[\\/:]/.test(name) && !Array.from(name).some(char => char.charCodeAt(0) < 32) &&
    !name.startsWith(".") && !name.startsWith("~") && !/\.(crdownload|part|partial|download|tmp|temp|filepart|opdownload)$/i.test(name) &&
    !/^(desktop\.ini|thumbs\.db)$/i.test(name);
}
function signature(stat: Stats): string {
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, stat.birthtimeMs].join(":");
}
// Non-recursive and metadata-only; never open or follow a candidate file.
export function scanRoot(root: RootView, revalidate: () => boolean): Observation[] {
  if (!root.available || root.role !== "inbox" || !revalidate()) throw new Error("Inbox grant unavailable");
  const result: Observation[] = [];
  const dir = opendirSync(root.path);
  try {
    let count = 0;
    for (;;) {
      const entry = dir.readSync();
      if (!entry) break;
      if (++count > MAX_ENTRIES) throw new Error("Inbox exceeds scan limit");
      if (!isCandidate(entry.name) || !entry.isFile() || entry.isSymbolicLink()) continue;
      if (!revalidate()) throw new Error("Inbox identity changed");
      const file = join(root.path, entry.name);
      if (!isWithin(root.path, file)) continue;
      try {
        const stat = lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || !Number.isSafeInteger(stat.size) || stat.nlink !== 1) continue;
        result.push({ rootId: root.id, name: entry.name, size: stat.size, signature: signature(stat) });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  } finally { dir.closeSync(); }
  if (!revalidate()) throw new Error("Inbox identity changed");
  return result;
}
interface Seen { signature: string; firstAt: number; scans: number; }
export class IntakeWatcher {
  private timer: ReturnType<typeof setInterval> | undefined;
  private pending = new Map<string, Seen>();
  lastScanAt: string | null = null;
  error: string | null = null;
  constructor(private readonly queue: IntakeQueue, private readonly roots: () => RootView[],
    private readonly onError: () => void, private readonly validate: (id: string) => boolean,
    private readonly clock: () => number = () => Date.now()) {}
  start(): void {
    if (this.timer) return;
    if (this.queue.configError) throw new Error("Intake queue configuration invalid");
    this.error = null;
    this.tick();
    if (!this.error) this.timer = setInterval(() => this.tick(), SCAN_INTERVAL_MS);
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined; this.pending.clear();
  }
  tick(): void {
    try {
      const roots = this.roots();
      if (roots.some(r => !r.available)) throw new Error("A granted root is unavailable");
      const inboxes = roots.filter(r => r.role === "inbox");
      if (inboxes.length > MAX_INBOXES) throw new Error("Maximum 10 monitored inboxes");
      const now = this.clock();
      const next = new Map<string, Seen>();
      for (const root of inboxes) {
        const observed = scanRoot(root, () => this.validate(root.id));
        const stable: Observation[] = [];
        for (const o of observed) {
          const k = o.rootId + "\0" + o.name;
          const prev = this.pending.get(k);
          const s = prev?.signature === o.signature ? { ...prev, scans: prev.scans + 1 } : { signature: o.signature, firstAt: now, scans: 1 };
          next.set(k, s);
          if (s.scans >= 3 && now - s.firstAt >= STABILITY_MS) stable.push(o);
        }
        if (!this.validate(root.id)) throw new Error("Inbox identity changed");
        this.queue.reconcile(root.id, observed, stable);
      }
      this.pending = next;
      this.lastScanAt = new Date(now).toISOString();
    } catch (error) {
      this.error = error instanceof Error ? error.message : "Intake scan failed";
      this.stop(); this.onError();
    }
  }
}
