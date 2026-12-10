import { defineConfig, externalizeDepsPlugin } from "electron-vite";
export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], build: { rollupOptions: { output: { format: "es", entryFileNames: "index.js" } } } },
  preload: { plugins: [externalizeDepsPlugin()], build: { rollupOptions: { output: { format: "cjs", entryFileNames: "index.cjs", inlineDynamicImports: true } } } },
  // Vite transforms JSX directly; no inline React-refresh preamble under strict CSP.
  renderer: { esbuild: { jsx: "automatic" } }
});
