import type { RootView } from "../../shared/contracts";
import type { IntakeQueue } from "./queue";
import { failedFingerprint, fingerprintFile, shouldHash } from "./fingerprint";

// Single-flight asynchronous hashing. Every stop invalidates previous work.
export class HashRunner {
  private generation = 0;
  private enabled = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight = false;
  error: string | null = null;
  constructor(private readonly queue: IntakeQueue, private readonly roots: () => RootView[],
    private readonly validate: (id: string) => boolean, private readonly onError: () => void,
    private readonly hash = fingerprintFile, private readonly clock = Date.now) {}
  start(): void {
    if (this.enabled) return;
    this.enabled = true; this.error = null; this.generation++;
    this.timer = setInterval(() => void this.tick(), 1000);
    void this.tick();
  }
  stop(): void {
    this.enabled = false; this.generation++;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
  async tick(): Promise<void> {
    if (!this.enabled || this.inFlight) return;
    this.inFlight = true;
    const generation = this.generation;
    try {
      const roots = this.roots().filter(r => r.available && r.role === "inbox");
      const byId = new Map(roots.map(r => [r.id, r]));
      const job = this.queue.list(new Set(byId.keys())).find(j => shouldHash(j, this.clock()));
      if (!job) return;
      const root = byId.get(job.rootId);
      if (!root) return;
      const allowed = () => this.enabled && this.generation === generation && this.validate(root.id) &&
        this.queue.isCurrent(job.id, job.signature);
      const attempts = (job.fingerprint?.attempts ?? 0) + 1;
      let result;
      try {
        const sha256 = await this.hash(job, root, allowed);
        result = { state: "hashed" as const, sha256, attempts, hashedAt: new Date(this.clock()).toISOString() };
      } catch (error) { result = failedFingerprint(error, attempts, this.clock()); }
      if (result && allowed()) this.queue.setFingerprint(job.id, job.signature, result);
    } catch {
      this.error = "Unable to persist or process fingerprint queue";
      this.stop(); this.onError();
    } finally { this.inFlight = false; }
  }
}
