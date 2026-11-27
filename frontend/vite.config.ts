import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In Docker, the browser talks to the `web` container and Vite proxies
// /api to the `api` service. For local dev, override with VITE_API_URL
// (default http://localhost:8000) — see src/api.ts.
const apiTarget = process.env.API_URL || "http://api:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/health": { target: apiTarget, changeOrigin: true },
    },
  },
  preview: {
    port: 5173,
    host: true,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/health": { target: apiTarget, changeOrigin: true },
    },
  },
});
