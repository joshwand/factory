import { defineConfig } from "vitest/config";

/** Many core tests start real git and CLI processes; under a loaded machine or a parallel run they need more than vitest's 5 s default. */
const TEST_TIMEOUT_MS = 30_000;

export default defineConfig({
  test: { testTimeout: TEST_TIMEOUT_MS, hookTimeout: TEST_TIMEOUT_MS },
});
