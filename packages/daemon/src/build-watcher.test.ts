import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { REPO_ROOT_ENV_VAR, createBuildBackup, currentBuildCliPath, envWithoutBackupMarker, backupDir, repoRootDir } from "./build-backup.js";
import { startFactoryd } from "./factoryd.js";
import { silentLogger } from "./logger.js";
import { makeTempHome, removeDir } from "./test-helpers.js";
import { BUILD_RETRY_INITIAL_MS, BUILD_SETTLE_MS, BuildWatcher, type BuildWatcherOptions, IGNORED_BUILD_FILE_SUFFIX, newestMtime } from "./build-watcher.js";
import type { Logger } from "./logger.js";

const T0 = 1_000_000;

function recordingLog(): { log: Logger; lines: { level: string; message: string }[] } {
  const lines: { level: string; message: string }[] = [];
  const at = (level: string) => (message: string) => {
    lines.push({ level, message });
  };
  return { log: { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") } as Logger, lines };
}

/** A watcher with a fake clock and a fake newest-mtime; `state` is edited between polls. */
function fixture(extra: Partial<BuildWatcherOptions> = {}) {
  const state = { mtime: T0 as number | undefined, now: T0 + 1, idle: true, auto: true, restartCode: 0 as number | null, requests: 0, checkProblem: undefined as string | undefined };
  const { log, lines } = recordingLog();
  const watcher = new BuildWatcher({
    home: "/unused",
    log,
    restartOnNewBuild: () => state.auto,
    pollMs: 1_000_000,
    now: () => state.now,
    newestMtime: async () => state.mtime,
    isIdle: () => state.idle,
    checkBuild: async () => state.checkProblem,
    requestRestart: async () => {
      state.requests += 1;
      return state.restartCode;
    },
    ...extra,
  });
  const advance = async (ms: number): Promise<void> => {
    state.now += ms;
    await watcher.poll();
  };
  return { state, watcher, lines, advance };
}

describe("BuildWatcher", () => {
  it("stays not pending while the build is unchanged", async () => {
    const f = fixture();
    await f.watcher.start();
    await f.advance(BUILD_SETTLE_MS * 3);
    expect(f.watcher.getStatus()).toEqual({ pending: false, detectedAt: null, autoRestart: true, restarting: false, error: null });
    expect(f.state.requests).toBe(0);
    f.watcher.stop();
  });

  it("logs a newer build once and marks it pending", async () => {
    const f = fixture({ isIdle: () => false });
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(1);
    await f.advance(1);
    expect(f.lines.filter((l) => l.message === "newer build on disk")).toHaveLength(1);
    expect(f.watcher.getStatus().pending).toBe(true);
    f.watcher.stop();
  });

  it("does not restart while the build is still changing within the settle time", async () => {
    const f = fixture();
    await f.watcher.start();
    for (let i = 1; i <= 5; i++) {
      f.state.mtime = T0 + i;
      await f.advance(BUILD_SETTLE_MS - 1);
    }
    expect(f.state.requests).toBe(0);
    expect(f.watcher.getStatus().pending).toBe(true);
    f.watcher.stop();
  });

  it("requests one restart while the child runs, however many polls follow", async () => {
    let finish: (code: number) => void = () => {};
    const f = fixture({
      requestRestart: () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    });
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(0);
    const requested = vi.spyOn(f.watcher as unknown as { restart(): Promise<void> }, "restart");
    await f.advance(BUILD_SETTLE_MS);
    await f.advance(BUILD_SETTLE_MS);
    await f.advance(BUILD_SETTLE_MS);
    expect(requested).toHaveBeenCalledTimes(1);
    expect(f.watcher.getStatus().restarting).toBe(true);
    finish(1);
    await vi.waitFor(() => expect(f.watcher.getStatus().restarting).toBe(false));
    f.watcher.stop();
  });

  it("requests a restart once stable and idle, and waits for idle when a step is running", async () => {
    const f = fixture();
    await f.watcher.start();
    f.state.idle = false;
    f.state.mtime = T0 + 500;
    await f.advance(0);
    await f.advance(BUILD_SETTLE_MS);
    await f.advance(BUILD_SETTLE_MS);
    expect(f.state.requests).toBe(0);
    f.state.idle = true;
    await f.advance(1);
    expect(f.state.requests).toBe(1);
    expect(f.lines.some((l) => l.message === "restarting onto newer build")).toBe(true);
    f.watcher.stop();
  });

  it("marks the build pending but requests nothing when restartOnNewBuild is false", async () => {
    const f = fixture();
    f.state.auto = false;
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(0);
    await f.advance(BUILD_SETTLE_MS * 2);
    expect(f.state.requests).toBe(0);
    expect(f.watcher.getStatus()).toMatchObject({ pending: true, autoRestart: false });
    f.state.auto = true;
    await f.advance(1);
    expect(f.state.requests).toBe(1);
    f.watcher.stop();
  });

  it("clears the in-flight flag, records the error and backs off with doubling delays when the restart child keeps failing", async () => {
    const f = fixture();
    f.state.restartCode = 1;
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(0);
    await f.advance(BUILD_SETTLE_MS);
    expect(f.state.requests).toBe(1);
    expect(f.watcher.getStatus().restarting).toBe(false);
    expect(f.watcher.getStatus().error).toContain("code 1");
    expect(f.lines.some((l) => l.level === "warn")).toBe(true);
    await f.advance(BUILD_RETRY_INITIAL_MS - 1);
    expect(f.state.requests).toBe(1);
    await f.advance(2);
    expect(f.state.requests).toBe(2);
    await f.advance(2 * BUILD_RETRY_INITIAL_MS - 1);
    expect(f.state.requests).toBe(2);
    await f.advance(2);
    expect(f.state.requests).toBe(3);
    f.watcher.stop();
  });

  it("does not restart onto a build that fails its start check, reports why, and retries after the backoff", async () => {
    const f = fixture();
    f.state.checkProblem = "the new build does not load: boom";
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(0);
    await f.advance(BUILD_SETTLE_MS);
    await f.advance(BUILD_SETTLE_MS);
    expect(f.state.requests).toBe(0);
    expect(f.watcher.getStatus()).toMatchObject({ pending: true, error: "the new build does not load: boom" });
    expect(f.lines.some((l) => l.level === "error")).toBe(true);
    f.state.checkProblem = undefined;
    await f.advance(BUILD_RETRY_INITIAL_MS);
    expect(f.state.requests).toBe(1);
    f.watcher.stop();
  });

  it("resets the backoff and the error when a newer build appears", async () => {
    const f = fixture();
    f.state.checkProblem = "broken";
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(0);
    await f.advance(BUILD_SETTLE_MS);
    expect(f.watcher.getStatus().error).toBe("broken");
    f.state.checkProblem = undefined;
    f.state.mtime = T0 + 900;
    await f.advance(1);
    expect(f.watcher.getStatus().error).toBeNull();
    await f.advance(BUILD_SETTLE_MS);
    expect(f.state.requests).toBe(1);
    f.watcher.stop();
  });

  it("notifies listeners only when the status changes", async () => {
    const f = fixture({ isIdle: () => false });
    const seen: boolean[] = [];
    f.watcher.onChange((s) => seen.push(s.pending));
    await f.watcher.start();
    await f.advance(1);
    f.state.mtime = T0 + 500;
    await f.advance(1);
    await f.advance(1);
    expect(seen).toEqual([false, true]);
    f.watcher.stop();
  });

  it("tolerates missing dist folders and never restarts", async () => {
    const f = fixture();
    f.state.mtime = undefined;
    await f.watcher.start();
    await f.advance(BUILD_SETTLE_MS * 3);
    expect(f.watcher.getStatus().pending).toBe(false);
    expect(f.state.requests).toBe(0);
    f.watcher.stop();
  });
});

describe("newestMtime", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("returns the newest file mtime across roots, skips tsbuildinfo and missing roots", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "factory-build-"));
    const a = path.join(dir, "a");
    const b = path.join(dir, "b", "nested");
    await mkdir(a, { recursive: true });
    await mkdir(b, { recursive: true });
    await writeFile(path.join(a, "x.js"), "");
    await writeFile(path.join(b, "y.js"), "");
    await writeFile(path.join(a, `cache${IGNORED_BUILD_FILE_SUFFIX}`), "");
    await utimes(path.join(a, "x.js"), 100, 100);
    await utimes(path.join(b, "y.js"), 200, 200);
    await utimes(path.join(a, `cache${IGNORED_BUILD_FILE_SUFFIX}`), 900, 900);
    expect(await newestMtime([a, path.join(dir, "b"), path.join(dir, "missing")])).toBe(200_000);
    expect(await newestMtime([path.join(dir, "missing")])).toBeUndefined();
  });
});

describe("factoryd build watching", () => {
  const POLL_MS = 10;
  const WAIT_MS = 300;
  const WAIT_FOR_RESTART_MS = 4000;

  async function runWith(watchBuild: boolean | undefined): Promise<number> {
    const home = await makeTempHome();
    const dist = path.join(home, "dist");
    await mkdir(dist);
    await writeFile(path.join(dist, "a.js"), "");
    await utimes(path.join(dist, "a.js"), 100, 100);
    const requestRestart = vi.fn(() => new Promise<number>(() => {}));
    const daemon = await startFactoryd({
      home,
      webPort: 0,
      version: "test",
      log: silentLogger,
      watchBuild,
      backupBuild: false,
      buildWatcher: { pollMs: POLL_MS, settleMs: 0, roots: [dist], isIdle: () => true, checkBuild: async () => undefined, requestRestart },
    });
    try {
      await writeFile(path.join(dist, "b.js"), "");
      if (watchBuild) await vi.waitFor(() => expect(requestRestart).toHaveBeenCalled(), { timeout: WAIT_FOR_RESTART_MS });
      else await new Promise((r) => setTimeout(r, WAIT_MS));
      return requestRestart.mock.calls.length;
    } finally {
      await daemon.shutdown();
      await removeDir(home);
    }
  }

  it("does not watch the build unless asked, so tests and embedded daemons never restart", async () => {
    expect(await runWith(undefined)).toBe(0);
  });

  it("restarts onto a newer build when asked to watch", async () => {
    expect(await runWith(true)).toBe(1);
  });
});

describe("restart child of the watcher", () => {
  it("runs the restart command with the wait timeout from the build on disk, without the backup marker", async () => {
    const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const spawnFn = ((_command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
      calls.push({ args, env: options.env });
      return { unref() {}, once(event: string, cb: (code: number) => void) { if (event === "exit") cb(0); } };
    }) as never;
    const home = await makeTempHome();
    const f = fixture({ home, requestRestart: undefined, spawnFn, cliPath: "/repo/cli.js" });
    process.env[REPO_ROOT_ENV_VAR] = "/repo";
    try {
      await f.watcher.start();
      f.state.mtime = T0 + 500;
      await f.advance(0);
      await f.advance(BUILD_SETTLE_MS);
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      expect(calls[0]!.args).toEqual(["/repo/cli.js", "restart", "--wait-timeout", "30s"]);
      expect(calls[0]!.env[REPO_ROOT_ENV_VAR]).toBeUndefined();
    } finally {
      delete process.env[REPO_ROOT_ENV_VAR];
      f.watcher.stop();
      await removeDir(home);
    }
  });

  it("uses the repository's cli, not the backup's neighbour, when running from the backup", () => {
    expect(currentBuildCliPath()).not.toContain("build-backup");
    process.env[REPO_ROOT_ENV_VAR] = "/repo";
    try {
      expect(currentBuildCliPath()).toBe(path.join("/repo", "packages", "daemon", "dist", "cli.js"));
    } finally {
      delete process.env[REPO_ROOT_ENV_VAR];
    }
    expect(envWithoutBackupMarker({ A: "1", [REPO_ROOT_ENV_VAR]: "/repo" })).toEqual({ A: "1" });
  });
});

describe("backup of the real build", () => {
  // Needs a dist that loads in place; a missing or half-built dist says nothing about the backup.
  const repoCli = path.join(repoRootDir(), "packages", "daemon", "dist", "cli.js");
  const built = existsSync(repoCli) && spawnSync(process.execPath, [repoCli, "help"]).status === 0;
  it.skipIf(!built)("loads and runs from the copy with its linked dependencies", async () => {
    const home = await makeTempHome();
    try {
      await createBuildBackup(home, "vtest");
      const cli = path.join(backupDir(home), "packages", "daemon", "dist", "cli.js");
      const help = spawnSync(process.execPath, [cli, "help"], { encoding: "utf8" });
      expect(help.status).toBe(0);
      expect(help.stderr).toContain("usage: factory");
      const marker = execFileSync(
        process.execPath,
        ["--input-type=module", "-e", `import(${JSON.stringify(path.join(backupDir(home), "packages", "daemon", "dist", "index.js"))}).then(()=>console.log("loaded"))`],
        { encoding: "utf8" },
      );
      expect(marker.trim()).toBe("loaded");
    } finally {
      await removeDir(home);
    }
  });
});
