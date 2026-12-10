import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { join, basename } from "node:path";
import type { IntakeJob, RootView, Fingerprint } from "../../shared/contracts";
import { isWithin } from "../runtime/root-policy";

export const MAX_HASH_BYTES = 512 * 1024 * 1024;
export const MAX_HASH_ATTEMPTS = 3;
export const HASH_RETRY_MS = 30_000;
const CHUNK_BYTES = 256 * 1024;

export function metadataSignature(stat: Stats): string {
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, stat.birthtimeMs].join(":");
}
export class FingerprintError extends Error {
  constructor(readonly code: "changed" | "unsafe" | "too-large" | "cancelled" | "io") { super(code); }
}
function ensureActive(allowed: () => boolean): void {
  if (!allowed()) throw new FingerprintError("cancelled");
}
function verify(stat: Stats, job: IntakeJob): void {
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new FingerprintError("unsafe");
  if (stat.size !== job.size || metadataSignature(stat) !== job.signature) throw new FingerprintError("changed");
}
function samePath(a: string, b: string): boolean {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
// Reads bytes only; no parsing, executing, writing or cloud requests.
export async function fingerprintFile(job: IntakeJob, root: RootView, allowed: () => boolean, onChunk?: (chunk: Buffer, offset: number) => void): Promise<string> {
  ensureActive(allowed);
  if (job.state !== "queued" || root.role !== "inbox" || root.id !== job.rootId || !root.available ||
      !job.name || basename(job.name) !== job.name || /[\\/:]/.test(job.name) ||
      job.name === "." || job.name === "..") throw new FingerprintError("unsafe");
  if (job.size > MAX_HASH_BYTES) throw new FingerprintError("too-large");
  const file = join(root.path, job.name);
  if (!isWithin(root.path, file)) throw new FingerprintError("unsafe");
  try {
    verify(await lstat(file), job);
    if (!samePath(await realpath(file), file)) throw new FingerprintError("unsafe");
    ensureActive(allowed);
    // O_NOFOLLOW is used where supported; Windows still needs pre/post identity checks.
    const flags = constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const handle = await open(file, flags);
    try {
      ensureActive(allowed);
      verify(await handle.stat(), job);
      const hash = createHash("sha256");
      const buffer = Buffer.alloc(CHUNK_BYTES);
      let offset = 0;
      while (offset < job.size) {
        ensureActive(allowed);
        const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, job.size - offset), offset);
        if (bytesRead === 0) throw new FingerprintError("changed");
        ensureActive(allowed);
        const chunk = buffer.subarray(0, bytesRead);
        hash.update(chunk);
        onChunk?.(chunk, offset);
        offset += bytesRead;
      }
      verify(await handle.stat(), job);
      verify(await lstat(file), job);
      if (!samePath(await realpath(file), file)) throw new FingerprintError("unsafe");
      ensureActive(allowed);
      return hash.digest("hex");
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof FingerprintError) throw error;
    if (!allowed()) throw new FingerprintError("cancelled");
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") throw new FingerprintError("changed");
    if (code === "ELOOP") throw new FingerprintError("unsafe");
    throw new FingerprintError("io");
  }
}
export function shouldHash(job: IntakeJob, now: number): boolean {
  if (job.state !== "queued") return false;
  const f = job.fingerprint;
  return !f || (f.state === "retry" && f.attempts < MAX_HASH_ATTEMPTS && now >= f.nextAttemptAt);
}
export function failedFingerprint(error: unknown, attempts: number, now: number): Fingerprint | undefined {
  const code = error instanceof FingerprintError ? error.code : "io";
  if (code === "cancelled") return undefined;
  if (code === "io" && attempts < MAX_HASH_ATTEMPTS) return { state: "retry", attempts, nextAttemptAt: now + HASH_RETRY_MS, reason: code };
  return { state: "failed", attempts, reason: code };
}
