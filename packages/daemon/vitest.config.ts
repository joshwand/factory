import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests resolve @factory/core from source so they do not need core built first.
export default defineConfig({
  resolve: {
    alias: {
      "@factory/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
    },
  },
});
