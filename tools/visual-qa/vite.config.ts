import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import svgr from "vite-plugin-svgr";

const here = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = resolve(here, "../..");
const allowedHosts = (process.env.VISUAL_QA_ALLOWED_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

export default defineConfig({
  root: here,
  server: {
    host: "0.0.0.0",
    port: 3002,
    strictPort: true,
    allowedHosts: ["localhost", "127.0.0.1", ...allowedHosts],
    fs: {
      allow: [projectRoot],
    },
  },
  resolve: {
    alias: {
      "@renderer": resolve(projectRoot, "src/renderer/src"),
      "@locales": resolve(projectRoot, "src/locales/index.ts"),
      "@shared": resolve(projectRoot, "src/shared/index.ts"),
      "@types": resolve(projectRoot, "src/types/index.ts"),
      "@resources": resolve(projectRoot, "resources"),
    },
    dedupe: ["react", "react-dom"],
  },
  plugins: [svgr(), react()],
  css: {
    preprocessorOptions: {
      scss: {
        api: "modern",
      },
    },
  },
});
