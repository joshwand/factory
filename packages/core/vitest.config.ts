import { defineConfig } from "vitest/config";

/** Per-test limit; the engine and backlog CLI tests start real processes and exceed the 5 s default when `pnpm -r test` runs every package at once. */
const TEST_TIMEOUT_MS = 60_000;

export default defineConfig({ test: { testTimeout: TEST_TIMEOUT_MS } });
