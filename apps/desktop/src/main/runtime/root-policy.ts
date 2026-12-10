import { lstatSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

const normalize = (value: string) => process.platform === "win32" ? value.toLowerCase() : value;
export function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(normalize(root), normalize(candidate));
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
}
export function overlaps(a: string, b: string): boolean { return isWithin(a, b) || isWithin(b, a); }
export interface DirectoryIdentity { path: string; dev: string; ino: string; }
export function inspectDirectory(input: string): DirectoryIdentity {
  if (!path.isAbsolute(input)) throw new Error("Absolute folder required");
  if (process.platform === "win32" && !/^[A-Za-z]:[\\/]/.test(input)) throw new Error("Only local drive paths are supported");
  const resolved = path.resolve(input);
  if (resolved === path.parse(resolved).root) throw new Error("Whole-drive access is not allowed");
  // Reject symlinks/junctions along the selected path rather than following aliases.
  for (let current = resolved; current !== path.parse(current).root; current = path.dirname(current)) {
    if (lstatSync(current).isSymbolicLink()) throw new Error("Linked folders are not allowed");
  }
  const canonical = realpathSync.native(resolved);
  if (normalize(canonical) !== normalize(resolved)) throw new Error("Folder alias is not allowed");
  const stat = statSync(canonical, { bigint: true });
  if (!stat.isDirectory()) throw new Error("Not a directory");
  return { path: canonical, dev: String(stat.dev), ino: String(stat.ino) };
}
export function assertAllowedRoot(candidate: DirectoryIdentity, existing: readonly string[], protectedPaths: readonly string[]): void {
  if (protectedPaths.some(root => overlaps(path.resolve(root), candidate.path))) throw new Error("Folder overlaps protected application or system data");
  if (existing.some(root => overlaps(root, candidate.path))) throw new Error("Folder overlaps an existing grant");
}
export function sameDirectory(expected: DirectoryIdentity): boolean {
  try {
    const actual = inspectDirectory(expected.path);
    return normalize(actual.path) === normalize(expected.path) && actual.dev === expected.dev && actual.ino === expected.ino;
  } catch { return false; }
}
