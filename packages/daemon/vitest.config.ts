import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Tests start real git processes, builds and daemons; on a busy machine the 5 s default fails them without any assertion failing. */
const TEST_TIMEOUT_MS = 30_000;

// Tests resolve @factory/core from source so they do not need core built first.
export default defineConfig({
  resolve: {
    alias: {
      "@factory/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
    },
  },
  test: { testTimeout: TEST_TIMEOUT_MS },
});
