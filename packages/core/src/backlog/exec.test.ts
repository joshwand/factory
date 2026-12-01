import { describe, expect, it } from "vitest";
import { defaultExec, ExecTimeoutError } from "./exec.js";

describe("defaultExec timeout", () => {
  it("kills a child that outlives timeoutMs and rejects with ExecTimeoutError", async () => {
    const started = Date.now();
    await expect(defaultExec(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { timeoutMs: 300 })).rejects.toBeInstanceOf(
      ExecTimeoutError,
    );
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("returns normal results, including non-zero exits, when the child finishes in time", async () => {
    const ok = await defaultExec(process.execPath, ["-e", "console.log('hi')"], { timeoutMs: 20_000 });
    expect(ok).toMatchObject({ exitCode: 0, stdout: "hi\n" });
    const bad = await defaultExec(process.execPath, ["-e", "process.exit(3)"], { timeoutMs: 20_000 });
    expect(bad.exitCode).toBe(3);
  });
});
