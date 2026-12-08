import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function cleanSiteAssetsPlugin() {
  return {
    name: "clean-docs-site-assets",
    buildStart() {
      const assetsDir = path.resolve(import.meta.dirname, "docs", "site-assets");
      if (fs.existsSync(assetsDir)) {
        fs.rmSync(assetsDir, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig({
  root: path.resolve(import.meta.dirname, "site-v2"),
  base: "./",
  publicDir: false,
  resolve: {
    alias: {
      "@site": path.resolve(import.meta.dirname, "site", "src"),
    },
  },
  plugins: [react(), tailwindcss(), cleanSiteAssetsPlugin()],
  build: {
    outDir: path.resolve(import.meta.dirname, "docs"),
    assetsDir: "site-assets",
    emptyOutDir: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 650,
    target: "es2020",
    rollupOptions: {
      output: {
        entryFileNames: "site-assets/main-[hash].js",
        chunkFileNames: "site-assets/[name]-[hash].js",
        assetFileNames: "site-assets/[name]-[hash][extname]",
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("react-dom") || id.includes("scheduler") || /node_modules[\\/]react[\\/]/.test(id)) {
              return "vendor-react";
            }
            if (
              id.includes("motion") ||
              id.includes("framer-motion") ||
              id.includes("@number-flow") ||
              id.includes("lenis")
            ) {
              return "vendor-motion";
            }
            if (id.includes("@hugeicons")) {
              return "vendor-icons";
            }
            return "vendor-misc";
          }
          return undefined;
        },
      },
    },
  },
});
