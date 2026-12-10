import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import type { RootGrant, RootRole, RootView } from "../../shared/contracts";
import { assertAllowedRoot, inspectDirectory, sameDirectory, type DirectoryIdentity } from "./root-policy";

interface StoredRoot extends RootGrant, DirectoryIdentity {}
interface Config { version: 1; roots: StoredRoot[]; keepRunningOnClose: boolean; }
const fresh = (): Config => ({ version: 1, roots: [], keepRunningOnClose: false });
export function isRole(value: unknown): value is RootRole { return value === "inbox" || value === "workspace"; }
function decode(raw: string): Config {
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object") throw new Error("Invalid config");
  const c = data as Partial<Config>;
  if (c.version !== 1 || typeof c.keepRunningOnClose !== "boolean" || !Array.isArray(c.roots) || c.roots.length > 100) throw new Error("Invalid config schema");
  const ids = new Set<string>();
  for (const r of c.roots) {
    if (!r || typeof r.id !== "string" || ids.has(r.id) || typeof r.path !== "string" ||
        !isRole(r.role) || typeof r.grantedAt !== "string" || typeof r.dev !== "string" || typeof r.ino !== "string") throw new Error("Invalid root");
    ids.add(r.id);
  }
  return c as Config;
}

export class RootStore {
  private config = fresh();
  readonly configError: boolean;
  constructor(private readonly file: string, private readonly protectedPaths: readonly string[]) {
    let failed = false;
    try {
      if (existsSync(file)) {
        const loaded = decode(readFileSync(file, "utf8"));
        // Reject overlapping or protected persisted grants; missing drives remain unavailable.
        const seen: string[] = [];
        for (const r of loaded.roots) {
          assertAllowedRoot(r, seen, protectedPaths);
          seen.push(r.path);
        }
        this.config = loaded;
      }
    } catch { failed = true; }
    this.configError = failed;
  }

  private save(next: Config): void {
    if (this.configError) throw new Error("Configuration is invalid; no changes permitted");
    mkdirSync(dirname(this.file), { recursive: true });
    const temporary = this.file + "." + randomUUID() + ".tmp";
    try {
      const fd = openSync(temporary, "wx", 0o600);
      try { writeFileSync(fd, JSON.stringify(next, null, 2) + "\n", "utf8"); fsyncSync(fd); }
      finally { closeSync(fd); }
      renameSync(temporary, this.file);
      this.config = next;
    } finally { rmSync(temporary, { force: true }); }
  }
  list(): RootView[] {
    return this.config.roots.map(({ id, path, role, grantedAt, dev, ino }) => ({
      id, path, role, grantedAt, available: sameDirectory({ path, dev, ino })
    }));
  }
  isAvailable(id: string): boolean {
    const root = this.config.roots.find(r => r.id === id);
    return !this.configError && !!root && sameDirectory(root);
  }
  grant(input: string, role: RootRole): void {
    if (!isRole(role)) throw new Error("Invalid role");
    if (this.config.roots.length >= 100) throw new Error("Root limit reached");
    const candidate = inspectDirectory(input);
    assertAllowedRoot(candidate, this.config.roots.map(r => r.path), this.protectedPaths);
    const grant: StoredRoot = { ...candidate, role, id: randomUUID(), grantedAt: new Date().toISOString() };
    this.save({ ...this.config, roots: [...this.config.roots, grant] });
  }
  revoke(id: string): void {
    if (!this.config.roots.some(r => r.id === id)) throw new Error("Unknown grant");
    this.save({ ...this.config, roots: this.config.roots.filter(r => r.id !== id) });
  }
  get keepRunningOnClose(): boolean { return this.config.keepRunningOnClose; }
  setKeepRunning(enabled: boolean): void { this.save({ ...this.config, keepRunningOnClose: enabled }); }
}
