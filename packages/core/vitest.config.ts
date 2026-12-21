import { defineConfig } from "vitest/config";

/** Many core tests drive real git and Backlog.md processes; the vitest default of 5 seconds is too short when the whole workspace's tests run at once. */
const TEST_TIMEOUT_MS = 30_000;

export default defineConfig({
  test: { testTimeout: TEST_TIMEOUT_MS },
});
