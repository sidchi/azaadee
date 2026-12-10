import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { pdfjsAssets } from "./scripts/pdfjsAssets.ts";

// Tauri expects a fixed dev server port and shows Rust errors in the same terminal.
export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  clearScreen: false,
  // The PDF.js chunk is loaded from disk, and only once a document is opened.
  build: { chunkSizeWarningLimit: 600 },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
