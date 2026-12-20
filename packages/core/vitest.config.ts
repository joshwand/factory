import { defineConfig } from "vitest/config";

/** Engine tests start real git processes and sessions; on a busy machine the 5 s default fails them without any assertion failing. */
const TEST_TIMEOUT_MS = 30_000;

export default defineConfig({ test: { testTimeout: TEST_TIMEOUT_MS } });
