import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@aeropulse/shared": path.resolve(__dirname, "../../../shared/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    allowedHosts: ["application-503-code-server.59bf323d-ae95-46f0-bf86-c4e146cad0b7", "localhost", "127.0.0.1"],
    proxy: {
      "/api": "http://localhost:3001",
      "/health": "http://localhost:3001",
      "/ws": {
        target: "ws://localhost:3001",
        ws: true,
      },
    },
  },
});
