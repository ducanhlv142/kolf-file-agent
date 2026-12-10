// A URL alone is insufficient: main also checks WebContents identity and frame.
export function isTrustedRendererUrl(actual: string, expected: string): boolean {
  try {
    const candidate = new URL(actual);
    const trusted = new URL(expected);
    if (!["file:", "http:", "https:"].includes(trusted.protocol)) return false;
    if (candidate.username || candidate.password || trusted.username || trusted.password) return false;
    // Hash navigation is allowed; path, origin, query and protocol must match.
    candidate.hash = "";
    trusted.hash = "";
    return candidate.href === trusted.href;
  } catch {
    return false;
  }
}
