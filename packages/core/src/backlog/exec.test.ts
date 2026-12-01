import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("terminates a grandchild that a launcher-style child forwards SIGTERM to", async () => {
    const dir = mkdtempSync(join(tmpdir(), "exec-launcher-"));
    const script = join(dir, "launcher.js");
    writeFileSync(
      script,
      `const { spawn } = require("node:child_process");
const real = spawn("sleep", ["60"], { stdio: "inherit" });
for (const sig of ["SIGTERM", "SIGHUP", "SIGQUIT"]) process.on(sig, () => real.kill(sig));
real.on("exit", () => process.exit(0));
require("node:fs").writeFileSync(${JSON.stringify(join(dir, "pid"))}, String(real.pid));
setInterval(() => {}, 1000);
`,
    );
    const run = defaultExec(process.execPath, [script], { timeoutMs: 1000 });
    await expect(run).rejects.toBeInstanceOf(ExecTimeoutError);
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    const deadline = Date.now() + 3000;
    let alive = true;
    while (alive && Date.now() < deadline) {
      try {
        process.kill(pid, 0);
        await new Promise((r) => setTimeout(r, 50));
      } catch {
        alive = false;
      }
    }
    if (alive) process.kill(pid, "SIGKILL");
    expect(alive).toBe(false);
  });
});
