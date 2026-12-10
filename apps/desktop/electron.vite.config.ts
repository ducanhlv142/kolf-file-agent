import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], build: { rollupOptions: { input: { index: resolve("src/main/index.ts"), "parser-worker": resolve("src/main/documents/parser-worker.ts") }, output: { format: "es", entryFileNames: "[name].js" } } } },
  preload: { plugins: [externalizeDepsPlugin()], build: { rollupOptions: { output: { format: "cjs", entryFileNames: "index.cjs", inlineDynamicImports: true } } } },
  // Vite transforms JSX directly; no inline React-refresh preamble under strict CSP.
  renderer: { esbuild: { jsx: "automatic" } }
});
