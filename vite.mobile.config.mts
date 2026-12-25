import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * The Android build. It is the same React app as the web build, but the entry
 * is `src/mobile/main.tsx`, which answers `/api/` inside the WebView and sends
 * real network traffic through the native plugin. The output folder is what
 * Capacitor packages into the APK.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
    },
  },
  build: {
    outDir: path.resolve(root, "dist-mobile"),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(root, "index.html"),
    },
  },
});