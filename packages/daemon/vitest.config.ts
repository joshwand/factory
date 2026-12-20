import { defineConfig } from "vitest/config";

/** Tests start real git processes, builds and daemons; on a busy machine the 5 s default fails them without any assertion failing. */
const TEST_TIMEOUT_MS = 30_000;

export default defineConfig({ test: { testTimeout: TEST_TIMEOUT_MS } });
