import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync, rmSync } from "node:fs";
import { dirname, isAbsolute, basename } from "node:path";
import type { IntakeJob, Fingerprint, DocumentSummary } from "../../shared/contracts";

import { validSummary } from "../documents/document-store";

export interface Observation {
  rootId: string; name: string; size: number; signature: string;
}
export const MAX_JOBS = 20000;
function key(rootId: string, name: string): string {
  return rootId + "\0" + (process.platform === "win32" ? name.toLowerCase() : name);
}
function validName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && !isAbsolute(name) && basename(name) === name &&
    !/[\\/:]/.test(name) && !Array.from(name).some(char => char.charCodeAt(0) < 32) && name !== "." && name !== "..";
}
function validFingerprint(value: unknown): value is Fingerprint {
  if (!value || typeof value !== "object") return false;
  const f = value as Partial<Fingerprint>;
  if (typeof f.attempts !== "number" || !Number.isInteger(f.attempts) || f.attempts < 1 || f.attempts > 3) return false;
  if (f.state === "hashed") return typeof f.sha256 === "string" && /^[a-f0-9]{64}$/.test(f.sha256) && typeof f.hashedAt === "string";
  if (f.state === "retry") return f.reason === "io" && typeof f.nextAttemptAt === "number" && Number.isSafeInteger(f.nextAttemptAt) && f.attempts < 3;
  return f.state === "failed" && ["io","changed","unsafe","too-large"].includes(f.reason ?? "");
}
function validJob(value: unknown): value is IntakeJob {
  if (!value || typeof value !== "object") return false;
  const j = value as Partial<IntakeJob>;
  return typeof j.id === "string" && typeof j.rootId === "string" &&
    typeof j.name === "string" && validName(j.name) &&
    typeof j.size === "number" && Number.isSafeInteger(j.size) && j.size >= 0 &&
    typeof j.signature === "string" && typeof j.detectedAt === "string" &&
    (j.fingerprint === undefined || validFingerprint(j.fingerprint)) &&
    (j.document === undefined || (validSummary(j.document) && j.fingerprint?.state === "hashed" && j.document.sha256 === j.fingerprint.sha256)) &&
    (j.state === "queued" || j.state === "missing" || j.state === "superseded");
}
export class IntakeQueue {
  private jobs: IntakeJob[] = [];
  readonly configError: boolean;
  constructor(private readonly file: string) {
    let failed = false;
    try {
      if (existsSync(file)) {
        const data = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; jobs?: unknown };
        if (data.version !== 1 || !Array.isArray(data.jobs) || data.jobs.length > MAX_JOBS || !data.jobs.every(validJob)) throw new Error("Invalid queue");
        const ids = new Set<string>(), active = new Set<string>();
        for (const job of data.jobs) {
          const k = key(job.rootId, job.name);
          if (ids.has(job.id) || (job.state === "queued" && active.has(k))) throw new Error("Duplicate queue identity");
          ids.add(job.id);
          if (job.state === "queued") active.add(k);
        }
        this.jobs = data.jobs;
      }
    } catch { failed = true; }
    this.configError = failed;
  }
  private save(jobs: IntakeJob[]): void {
    if (this.configError) throw new Error("Intake configuration invalid");
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + "." + randomUUID() + ".tmp";
    try {
      const fd = openSync(tmp, "wx", 0o600);
      try { writeFileSync(fd, JSON.stringify({ version: 1, jobs }) + "\n", "utf8"); fsyncSync(fd); }
      finally { closeSync(fd); }
      renameSync(tmp, this.file);
      this.jobs = jobs;
    } finally { rmSync(tmp, { force: true }); }
  }
  // Only return metadata for currently authorized inbox roots.
  list(rootIds: ReadonlySet<string>): IntakeJob[] {
    return this.jobs.filter(j => rootIds.has(j.rootId)).map(j => ({ ...j }));
  }
  isCurrent(id: string, signature: string): boolean {
    return !this.configError && this.jobs.some(j => j.id === id && j.signature === signature && j.state === "queued");
  }
  setFingerprint(id: string, signature: string, fingerprint: Fingerprint): boolean {
    if (!validFingerprint(fingerprint)) throw new Error("Invalid fingerprint");
    if (!this.isCurrent(id, signature)) return false;
    this.save(this.jobs.map(j => j.id === id ? { ...j, fingerprint } : j));
    return true;
  }
  setDocument(id: string, signature: string, document: DocumentSummary): boolean {
    if (!validSummary(document)) throw new Error("Invalid document summary");
    const job = this.jobs.find(j => j.id === id);
    if (!job || !this.isCurrent(id, signature) || job.fingerprint?.state !== "hashed" || job.fingerprint.sha256 !== document.sha256) return false;
    this.save(this.jobs.map(j => j.id === id ? { ...j, document } : j));
    return true;
  }
  reconcile(rootId: string, observed: readonly Observation[], stable: readonly Observation[]): void {
    if (this.configError) throw new Error("Intake configuration invalid");
    const seen = new Map(observed.map(o => [key(o.rootId, o.name), o]));
    const active = new Map<string, IntakeJob>();
    let changed = false;
    const next = this.jobs.map(j => {
      if (j.rootId !== rootId || j.state !== "queued") return j;
      const k = key(j.rootId, j.name);
      const o = seen.get(k);
      if (!o || o.signature !== j.signature) {
        changed = true;
        return { ...j, state: o ? "superseded" as const : "missing" as const };
      }
      active.set(k, j); return j;
    });
    for (const o of stable) {
      const k = key(o.rootId, o.name);
      if (o.rootId !== rootId || !validName(o.name) || seen.get(k)?.signature !== o.signature || active.has(k)) continue;
      if (next.length >= MAX_JOBS) throw new Error("Intake queue capacity reached");
      const job: IntakeJob = { id: randomUUID(), ...o, detectedAt: new Date().toISOString(), state: "queued" };
      next.push(job); active.set(k, job); changed = true;
    }
    if (changed) this.save(next);
  }
  revoke(rootId: string): void {
    const next = this.jobs.filter(j => j.rootId !== rootId);
    if (next.length !== this.jobs.length) this.save(next);
  }
}
