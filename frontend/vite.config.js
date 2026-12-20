import { defineConfig } from "vite";

const proxy = {
  "/api": { target: process.env.SCAMGUARD_API_TARGET || "http://127.0.0.1:8080", changeOrigin: true },
};

export default defineConfig({
  server: { port: 5173, strictPort: true, proxy },
  preview: { proxy },
});
