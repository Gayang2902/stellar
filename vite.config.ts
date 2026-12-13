import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxy = {
    "/api/subtitle-offsets": {
      target: env.STELLAR_SETTINGS_URL || "http://127.0.0.1:8921",
      changeOrigin: true,
    },
    "/jellyfin": {
      target: (env.JELLYFIN_URL || "http://127.0.0.1:8096").replace(/\/$/, ""),
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/jellyfin/, ""),
    },
  };
  return { plugins: [react()], server: { proxy }, preview: { proxy } };
});
