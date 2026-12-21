import { spawn } from "node:child_process";
import path from "node:path";
import { existsSync } from "node:fs";
import { MIGRATIONS, Store, loadSqlite } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STATE_DB_FILENAME } from "./factoryd.js";
import { readInstance, writeInstanceAtomic } from "./instance.js";
import { isPidAlive } from "./process-info.js";
import { RestartError, formatElapsed, runRestart } from "./restart.js";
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

const { DatabaseSync } = loadSqlite();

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

/** Creates state.db with the current schema, as a running factoryd would have. */
function createStateDb(): void {
  Store.open(path.join(home, STATE_DB_FILENAME)).close();
}

/**
 * Seeds a TASK-1 run in state implement with a running implement step (or, with
 * betweenSteps, a finished claim step and no running step) and returns a function that
 * finishes it: the step done and the run awaiting the human.
 */
function seedActiveRun(options: { betweenSteps?: boolean } = {}): { runId: number; finish: () => void } {
  const store = Store.open(path.join(home, STATE_DB_FILENAME));
  try {
    const project = store.upsertProject({ mainPath: "/tmp/p", slug: "p" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implement", factoryVersion: "t" });
    const step = options.betweenSteps
      ? store.createStep({ runId: run.id, role: "claim", state: "done", startedAt: 1 })
      : store.createStep({ runId: run.id, role: "implement", state: "running", startedAt: 1 });
    return {
      runId: run.id,
      finish: () => {
        const s = Store.open(path.join(home, STATE_DB_FILENAME));
        try {
          s.updateStep(step.id, { state: "done" });
          s.updateRun(run.id, { state: "awaiting-human" });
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

describe("factory restart when the new build fails to start", () => {
  const failingStart = async (): Promise<never> => {
    throw new Error("factoryd exited before it was ready (exit code 1)\n--- last lines of factoryd.out ---\nboom");
  };

  it("stops the old factoryd, starts the previous build with the first line of the failure, and still fails the restart", async () => {
    const old = await startFixture(home, "v1");
    createStateDb();
    const startFallback = vi.fn(async (h: string) => startFixture(h, "v1-previous"));
    await expect(runRestart({ home, start: failingStart, startFallback, write })).rejects.toThrow(
      /new build failed to start \(factoryd exited before it was ready \(exit code 1\)\); started the previous build instead: v1-previous/,
    );
    expect(startFallback).toHaveBeenCalledWith(home, "factoryd exited before it was ready (exit code 1)");
    expect(isPidAlive(old.pid)).toBe(false);
    const info = await readInstance(home);
    expect(info?.version).toBe("v1-previous");
    expect(await answers(info!.port!, info!.token!)).toBe(200);
    expect(lines.some((l) => l.includes("starting the previous build"))).toBe(true);
  });

  it("reports both failures when the previous build cannot be started either", async () => {
    await startFixture(home, "v1");
    createStateDb();
    const startFallback = async (): Promise<never> => {
      throw new Error("no backup of the previous build");
    };
    await expect(runRestart({ home, start: failingStart, startFallback, write })).rejects.toThrow(
      /previous build could not be started: no backup of the previous build/,
    );
  });

  it("rethrows the start failure when no fallback applies", async () => {
    await startFixture(home, "v1");
    createStateDb();
    await expect(runRestart({ home, start: failingStart, write })).rejects.toThrow(/exited before it was ready/);
  });
});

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
    createStateDb();
    seedActiveRun().finish();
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
    const { runId, finish } = seedActiveRun();
    let finishedAt = 0;
    // The work ends a while after restart first reports waiting, so a slow start on a busy machine cannot finish it before the first check.
    const waitingReported = setInterval(() => {
      if (lines.length === 0) return;
      clearInterval(waitingReported);
      setTimeout(() => {
        finishedAt = Date.now();
        finish();
      }, 300);
    }, 10);
    const start = vi.fn(async (h: string) => {
      expect(finishedAt).toBeGreaterThan(0);
      expect(isPidAlive(old.pid)).toBe(false);
      return startV2(h);
    });
    const line = await runRestart({ home, start, write, pollMs: TEST_POLL_MS, progressIntervalMs: 100 });
    clearInterval(waitingReported);
    expect(start).toHaveBeenCalledTimes(1);
    expect(lines[0]).toBe(
      `waiting for running work to finish before restarting (--now skips the wait): run ${runId} (TASK-1, implement)`,
    );
    expect(lines.filter((l) => l.startsWith("still waiting (")).length).toBeGreaterThan(0);
    expect(lines.at(-1)).toMatch(/^no work running after \d+(ms|s); restarting$/);
    expect(line).toMatch(new RegExp(`^restarted factoryd: v1 \\(pid ${old.pid}\\) -> v2 \\(pid \\d+\\), port \\d+$`));
  });

  it("gives up after the wait timeout without stopping factoryd, naming the running step and --now", async () => {
    const old = await startFixture(home, "v1");
    const { runId } = seedActiveRun();
    const start = vi.fn(startV2);
    const attempt = runRestart({ home, start, write, pollMs: TEST_POLL_MS, waitTimeoutMs: 200 });
    await expect(attempt).rejects.toBeInstanceOf(RestartError);
    await expect(attempt).rejects.toThrow(
      new RegExp(`gave up after 200ms waiting for running work: run ${runId} \\(TASK-1, implement\\); factoryd was not restarted\\. Use --now`),
    );
    expect(start).not.toHaveBeenCalled();
    expect(isPidAlive(old.pid)).toBe(true);
    expect((await readInstance(home))!.pid).toBe(old.pid);
  });

  it("stops waiting when the factoryd it waits on exits, says so and starts the new instance", async () => {
    const old = await startFixture(home, "v1");
    const { runId } = seedActiveRun();
    setTimeout(() => process.kill(old.pid, "SIGKILL"), 300);
    const start = vi.fn(startV2);
    const started = Date.now();
    const line = await runRestart({ home, start, write, pollMs: TEST_POLL_MS, waitTimeoutMs: 20_000 });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(lines[0]).toBe(`waiting for running work to finish before restarting (--now skips the wait): run ${runId} (TASK-1, implement)`);
    expect(lines.at(-1)).toBe(`factoryd (pid ${old.pid}) is no longer running; not waiting for its work; starting a new one`);
    const info = await readInstance(home);
    expect(line).toBe(`started factoryd v2 (pid ${info!.pid}), port ${info!.port}`);
  });

  it("does not look at running work when no live factoryd owns the home", async () => {
    createStateDb();
    seedActiveRun();
    const dead = await spawnIdle("factoryd");
    dead.kill("SIGKILL");
    await waitForExit(dead);
    await writeInstanceAtomic(home, { pid: dead.pid as number, version: "old", startedAt: "2026-01-01T00:00:00Z" });
    await runRestart({ home, start: startV2, write, waitTimeoutMs: 100 });
    expect(lines).toEqual([`factoryd.json names pid ${dead.pid}, which is not a running factoryd; starting a new one`]);
  });

  it("waits for a run between steps (mid-flight state, no running step)", async () => {
    const old = await startFixture(home, "v1");
    const { runId, finish } = seedActiveRun({ betweenSteps: true });
    setTimeout(finish, 300);
    const line = await runRestart({ home, start: startV2, write, pollMs: TEST_POLL_MS });
    expect(lines[0]).toBe(
      `waiting for running work to finish before restarting (--now skips the wait): run ${runId} (TASK-1, run state implement)`,
    );
    expect(line).toMatch(new RegExp(`^restarted factoryd: v1 \\(pid ${old.pid}\\) -> v2`));
  });

  it("refuses to restart when state.db is missing, without creating it", async () => {
    const old = await startFixture(home, "v1");
    const start = vi.fn(startV2);
    await expect(runRestart({ home, start, write })).rejects.toThrow(
      /cannot check for running work: .*state\.db does not exist; factoryd was not restarted \(--now skips the check\)/,
    );
    expect(existsSync(path.join(home, STATE_DB_FILENAME))).toBe(false);
    expect(start).not.toHaveBeenCalled();
    expect(isPidAlive(old.pid)).toBe(true);
  });

  it("refuses to restart when state.db has a schema newer than this build, leaving it untouched", async () => {
    await startFixture(home, "v1");
    createStateDb();
    const db = new DatabaseSync(path.join(home, STATE_DB_FILENAME));
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    db.close();
    await expect(runRestart({ home, start: startV2, write })).rejects.toBeInstanceOf(RestartError);
    await expect(runRestart({ home, start: startV2, write })).rejects.toThrow(/schema version \d+; this build understands/);
  });

  it("--now restarts at once while a step is running", async () => {
    const old = await startFixture(home, "v1");
    seedActiveRun();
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

describe("formatElapsed", () => {
  it("prints milliseconds below a second, then seconds, then minutes and seconds", () => {
    expect(formatElapsed(200)).toBe("200ms");
    expect(formatElapsed(42_000)).toBe("42s");
    expect(formatElapsed(185_000)).toBe("3m05s");
  });
});
