import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readdirSync, rmSync } from "node:fs";

/** The game loads the WebP copies of the board art; the PNG sources stay out of the shipped build. */
const dropFruitPng = {
  name: "drop-fruit-png",
  apply: "build" as const,
  closeBundle() {
    const dir = "dist/fruits";
    try {
      for (const f of readdirSync(dir)) if (f.endsWith(".png")) rmSync(`${dir}/${f}`);
    } catch { /* no art folder: nothing to drop */ }
  },
};

export default defineConfig({
  plugins: [react(), dropFruitPng],
  // stamps art URLs so the server can cache pictures for long and a new build still gets fresh ones
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
  build: { target: "es2020", chunkSizeWarningLimit: 2000 },
});
