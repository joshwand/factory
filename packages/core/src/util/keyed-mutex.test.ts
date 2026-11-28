import { describe, expect, it } from "vitest";
import { KeyedMutex } from "./keyed-mutex.js";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("KeyedMutex", () => {
  it("serializes work for the same key", async () => {
    const m = new KeyedMutex();
    const log: string[] = [];
    await Promise.all([
      m.run("a", async () => {
        log.push("1 start");
        await tick(20);
        log.push("1 end");
      }),
      m.run("a", async () => {
        log.push("2 start");
        log.push("2 end");
      }),
    ]);
    expect(log).toEqual(["1 start", "1 end", "2 start", "2 end"]);
  });

  it("runs different keys concurrently", async () => {
    const m = new KeyedMutex();
    const log: string[] = [];
    await Promise.all([
      m.run("a", async () => {
        log.push("a start");
        await tick(20);
        log.push("a end");
      }),
      m.run("b", async () => {
        log.push("b start");
      }),
    ]);
    expect(log.indexOf("b start")).toBeLessThan(log.indexOf("a end"));
  });

  it("continues after a rejected task and clears idle keys", async () => {
    const m = new KeyedMutex();
    await expect(m.run("a", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(m.run("a", async () => 7)).resolves.toBe(7);
    expect(m.isBusy("a")).toBe(false);
  });
});
