import type { BacklogAdapter } from "@factory/core";
import { describe, expect, it } from "vitest";
import { replayHeldWrites } from "./held-writes.js";
import type { Logger } from "./logger.js";

const logger = (lines: Array<[string, string, Record<string, unknown> | undefined]>): Logger => ({
  debug() {},
  info: (m, f) => void lines.push(["info", m, f]),
  warn: (m, f) => void lines.push(["warn", m, f]),
  error: (m, f) => void lines.push(["error", m, f]),
});
const adapter = (result: object) => ({ flushHeld: async () => result }) as unknown as BacklogAdapter;

describe("replayHeldWrites", () => {
  it("logs an error with the path, counts and reason when a replay fails", async () => {
    const lines: Array<[string, string, Record<string, unknown> | undefined]> = [];
    await replayHeldWrites(adapter({ flushed: 1, remaining: 2, error: new Error("lock") }), "/p", logger(lines));
    expect(lines).toHaveLength(1);
    expect(lines[0]![0]).toBe("error");
    expect(lines[0]![2]).toEqual({ path: "/p", flushed: 1, remaining: 2, error: "lock" });
  });
  it("logs info when writes were applied and nothing when there were none", async () => {
    const lines: Array<[string, string, Record<string, unknown> | undefined]> = [];
    await replayHeldWrites(adapter({ flushed: 2, remaining: 0 }), "/p", logger(lines));
    await replayHeldWrites(adapter({ flushed: 0, remaining: 0 }), "/p", logger(lines));
    expect(lines.map((l) => l[0])).toEqual(["info"]);
  });
});
