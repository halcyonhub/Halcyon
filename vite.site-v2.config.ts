import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function copyDocsAssetsPlugin() {
  return {
    name: "copy-docs-assets-to-site-v2",
    closeBundle() {
      const root = import.meta.dirname;
      const outDir = path.resolve(root, "dist-site-v2");
      const srcAssets = path.resolve(root, "docs", "assets");
      const dstAssets = path.resolve(outDir, "assets");
      if (fs.existsSync(srcAssets)) {
        fs.cpSync(srcAssets, dstAssets, { recursive: true, force: true });
      }
      const srcIcon = path.resolve(root, "docs", "halcyon.svg");
      if (fs.existsSync(srcIcon)) {
        fs.copyFileSync(srcIcon, path.resolve(outDir, "halcyon.svg"));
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
  plugins: [react(), tailwindcss(), copyDocsAssetsPlugin()],
  build: {
    outDir: path.resolve(import.meta.dirname, "dist-site-v2"),
    assetsDir: "v2-assets",
    emptyOutDir: true,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 650,
    target: "es2020",
    rollupOptions: {
      output: {
        entryFileNames: "v2-assets/main-[hash].js",
        chunkFileNames: "v2-assets/[name]-[hash].js",
        assetFileNames: "v2-assets/[name]-[hash][extname]",
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("react-dom") || id.includes("scheduler") || /node_modules[\\/]react[\\/]/.test(id)) {
              return "vendor-react";
            }
            if (id.includes("motion") || id.includes("framer-motion") || id.includes("@number-flow") || id.includes("lenis")) {
              return "vendor-motion";
            }
            if (id.includes("@hugeicons")) return "vendor-icons";
            return "vendor-misc";
          }
          return undefined;
        },
      },
    },
  },
});
