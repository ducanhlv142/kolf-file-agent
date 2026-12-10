import { describe, expect, it } from "vitest";
import { isTrustedRendererUrl } from "./security";
describe("renderer URL trust boundary", () => {
  it.each([
    ["file:///C:/app/index.html", "file:///C:/app/index.html", true],
    ["file:///C:/app/index.html#settings", "file:///C:/app/index.html", true],
    ["file:///C:/other/index.html", "file:///C:/app/index.html", false],
    ["https://evil.example", "file:///C:/app/index.html", false],
    ["http://localhost:5173/", "http://localhost:5173/", true],
    ["http://localhost:5173/other", "http://localhost:5173/", false],
    ["http://localhost:5173/?x=1", "http://localhost:5173/", false],
    ["http://localhost:5174/", "http://localhost:5173/", false],
    ["http://user:pass@localhost:5173/", "http://localhost:5173/", false],
    ["javascript:alert(1)", "javascript:alert(1)", false],
    ["invalid", "invalid", false]
  ] as const)("%s vs %s", (actual, expected, accepted) => {
    expect(isTrustedRendererUrl(actual, expected)).toBe(accepted);
  });
});
