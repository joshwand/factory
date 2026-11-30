import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { devProxy } from "./proxy.js";

export default defineConfig(({ command }) => ({
  plugins: [react()],
  build: { outDir: "dist" },
  server: { proxy: command === "serve" ? devProxy() : {} },
}));
