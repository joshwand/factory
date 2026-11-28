import { readFile, readdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  InstanceAlreadyRunningError,
  INSTANCE_FILENAME,
  acquireInstance,
  readInstance,
  stopInstance,
  writeInstanceAtomic,
} from "./instance.js";
import { hasExited, killSpawned, makeTempHome, removeDir, spawnIdle, waitForExit } from "./test-helpers.js";

let home: string;
beforeEach(async () => {
  home = await makeTempHome();
});
afterEach(async () => {
  await killSpawned();
  await removeDir(home);
});

const mine = { pid: process.pid, version: "abc1234", startedAt: "2026-01-01T00:00:00.000Z" };

describe("instance lock", () => {
  it("refuses while a live factoryd holds the file", async () => {
    const live = await spawnIdle("factoryd");
    await writeInstanceAtomic(home, { ...mine, pid: live.pid as number });
    await expect(acquireInstance(home, mine)).rejects.toBeInstanceOf(InstanceAlreadyRunningError);
    expect((await readInstance(home))?.pid).toBe(live.pid);
  });

  it("recovers a stale file with a dead pid", async () => {
    const dead = await spawnIdle("factoryd");
    dead.kill("SIGKILL");
    await waitForExit(dead);
    await writeInstanceAtomic(home, { ...mine, pid: dead.pid as number });
    const { recoveredStale } = await acquireInstance(home, mine);
    expect(recoveredStale?.pid).toBe(dead.pid);
    expect((await readInstance(home))?.pid).toBe(process.pid);
  });

  it("recovers a stale file whose pid was reused by another command", async () => {
    const other = await spawnIdle("not-the-daemon");
    await writeInstanceAtomic(home, { ...mine, pid: other.pid as number });
    const { recoveredStale } = await acquireInstance(home, mine);
    expect(recoveredStale?.pid).toBe(other.pid);
    expect(hasExited(other)).toBe(false);
  });

  it("writes factoryd.json atomically and leaves no temp files", async () => {
    await writeInstanceAtomic(home, mine);
    expect(JSON.parse(await readFile(`${home}/${INSTANCE_FILENAME}`, "utf8"))).toEqual(mine);
    expect(await readdir(home)).toEqual([INSTANCE_FILENAME]);
  });
});

describe("stopInstance", () => {
  it("reports not-running without a file", async () => {
    expect(await stopInstance(home)).toEqual({ status: "not-running" });
  });

  it("sends SIGTERM to a process that looks like factoryd and waits for exit", async () => {
    const dummy = await spawnIdle("factoryd");
    await writeInstanceAtomic(home, { ...mine, pid: dummy.pid as number });
    const result = await stopInstance(home, { timeoutMs: 5000, pollMs: 20 });
    expect(result.status).toBe("stopped");
    await waitForExit(dummy);
    expect(dummy.signalCode).toBe("SIGTERM");
  });

  it("does not signal a pid whose command is not factoryd", async () => {
    const other = await spawnIdle("something-else");
    await writeInstanceAtomic(home, { ...mine, pid: other.pid as number });
    expect((await stopInstance(home)).status).toBe("stale");
    expect(hasExited(other)).toBe(false);
  });
});
