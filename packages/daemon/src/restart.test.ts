import { spawn } from "node:child_process";
import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STATE_DB_FILENAME } from "./factoryd.js";
import { readInstance, writeInstanceAtomic } from "./instance.js";
import { isPidAlive } from "./process-info.js";
import { RestartError, runRestart } from "./restart.js";
import {
  TEST_POLL_MS,
  detachedPids,
  killDetached,
  killSpawned,
  makeTempHome,
  removeDir,
  spawnIdle,
  startFixture,
  waitForExit,
  waitUntilGone,
} from "./test-helpers.js";

let home: string;
let lines: string[];
beforeEach(async () => {
  home = await makeTempHome();
  lines = [];
});
afterEach(async () => {
  killDetached();
  await killSpawned();
  await removeDir(home);
});

const write = (line: string): void => {
  lines.push(line);
};

async function answers(port: number, token: string): Promise<number> {
  const response = await fetch(`http://127.0.0.1:${port}/api/projects`, { headers: { Authorization: `Bearer ${token}` } });
  await response.body?.cancel();
  return response.status;
}

/** Seeds a running implement step for TASK-1 and returns a function that marks it done. */
function seedRunningStep(): { runId: number; finish: () => void } {
  const store = Store.open(path.join(home, STATE_DB_FILENAME));
  try {
    const project = store.upsertProject({ mainPath: "/tmp/p", slug: "p" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implementing", factoryVersion: "t" });
    const step = store.createStep({ runId: run.id, role: "implement", state: "running", startedAt: 1 });
    return {
      runId: run.id,
      finish: () => {
        const s = Store.open(path.join(home, STATE_DB_FILENAME));
        try {
          s.updateStep(step.id, { state: "done" });
        } finally {
          s.close();
        }
      },
    };
  } finally {
    store.close();
  }
}

const startV2 = (h: string) => startFixture(h, "v2");

describe("factory restart", () => {
  it("starts factoryd when there is no factoryd.json", async () => {
    const line = await runRestart({ home, start: startV2, write });
    expect(lines).toEqual(["factoryd is not running (no factoryd.json); starting it"]);
    const info = await readInstance(home);
    expect(line).toBe(`started factoryd v2 (pid ${info!.pid}), port ${info!.port}`);
    expect(await answers(info!.port!, info!.token!)).toBe(200);
  });

  it("reports a stale factoryd.json and replaces it", async () => {
    const dead = await spawnIdle("factoryd");
    dead.kill("SIGKILL");
    await waitForExit(dead);
    await writeInstanceAtomic(home, { pid: dead.pid as number, version: "old", startedAt: "2026-01-01T00:00:00Z" });
    const line = await runRestart({ home, start: startV2, write });
    expect(lines).toEqual([`factoryd.json names pid ${dead.pid}, which is not a running factoryd; starting a new one`]);
    const info = await readInstance(home);
    expect(info!.pid).not.toBe(dead.pid);
    expect(line).toBe(`started factoryd v2 (pid ${info!.pid}), port ${info!.port}`);
  });

  it("restarts an idle factoryd: the old pid exits and the new one answers", async () => {
    const old = await startFixture(home, "v1");
    const line = await runRestart({ home, start: startV2, write, pollMs: TEST_POLL_MS });
    const info = await readInstance(home);
    expect(line).toBe(`restarted factoryd: v1 (pid ${old.pid}) -> v2 (pid ${info!.pid}), port ${info!.port}`);
    expect(info!.pid).not.toBe(old.pid);
    expect(isPidAlive(old.pid)).toBe(false);
    expect(await answers(info!.port!, info!.token!)).toBe(200);
    expect(lines).toEqual([]);
  });

  it("waits for a running step to finish, reporting the wait, then restarts", async () => {
    const old = await startFixture(home, "v1");
    const { runId, finish } = seedRunningStep();
    let finishedAt = 0;
    setTimeout(() => {
      finishedAt = Date.now();
      finish();
    }, 300);
    const start = vi.fn(async (h: string) => {
      expect(finishedAt).toBeGreaterThan(0);
      expect(isPidAlive(old.pid)).toBe(false);
      return startV2(h);
    });
    const line = await runRestart({ home, start, write, pollMs: TEST_POLL_MS, progressIntervalMs: 100 });
    expect(start).toHaveBeenCalledTimes(1);
    expect(lines[0]).toBe(
      `waiting for running steps to finish before restarting (--now skips the wait): run ${runId} (TASK-1, implement)`,
    );
    expect(lines.filter((l) => l.startsWith("still waiting (")).length).toBeGreaterThan(0);
    expect(lines.at(-1)).toMatch(/^no steps running after \d+s; restarting$/);
    expect(line).toMatch(new RegExp(`^restarted factoryd: v1 \\(pid ${old.pid}\\) -> v2 \\(pid \\d+\\), port \\d+$`));
  });

  it("gives up after the wait timeout without stopping factoryd, naming the running step and --now", async () => {
    const old = await startFixture(home, "v1");
    const { runId } = seedRunningStep();
    const start = vi.fn(startV2);
    const attempt = runRestart({ home, start, write, pollMs: TEST_POLL_MS, waitTimeoutMs: 200 });
    await expect(attempt).rejects.toBeInstanceOf(RestartError);
    await expect(attempt).rejects.toThrow(
      new RegExp(`gave up after 0s waiting for running steps: run ${runId} \\(TASK-1, implement\\); factoryd was not restarted\\. Use --now`),
    );
    expect(start).not.toHaveBeenCalled();
    expect(isPidAlive(old.pid)).toBe(true);
    expect((await readInstance(home))!.pid).toBe(old.pid);
  });

  it("--now restarts at once while a step is running", async () => {
    const old = await startFixture(home, "v1");
    seedRunningStep();
    const line = await runRestart({ home, now: true, start: startV2, write, pollMs: TEST_POLL_MS });
    expect(lines).toEqual([]);
    expect(line).toMatch(new RegExp(`^restarted factoryd: v1 \\(pid ${old.pid}\\) -> v2 \\(pid \\d+\\), port \\d+$`));
    await waitUntilGone(old.pid);
  });

  it("fails without starting a second instance when the old factoryd does not stop", async () => {
    const script = "process.on('SIGTERM', () => {}); process.stdout.write('ready\\n'); setInterval(() => {}, 1000)";
    const stubborn = spawn(process.execPath, ["-e", script, "factoryd"], { stdio: ["ignore", "pipe", "ignore"] });
    detachedPids.add(stubborn.pid as number);
    // The child prints once its SIGTERM handler is installed.
    await new Promise<void>((resolve) => stubborn.stdout!.once("data", () => resolve()));
    await writeInstanceAtomic(home, { pid: stubborn.pid as number, version: "v1", startedAt: "2026-01-01T00:00:00Z" });
    const start = vi.fn(startV2);
    await expect(runRestart({ home, now: true, start, write, stop: { timeoutMs: 300, pollMs: TEST_POLL_MS } })).rejects.toThrow(
      `sent SIGTERM to factoryd (pid ${stubborn.pid}) but it is still running; not starting a second instance`,
    );
    expect(start).not.toHaveBeenCalled();
  });
});
