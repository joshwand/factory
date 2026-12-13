import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILD_SETTLE_MS, BuildWatcher, type BuildWatcherOptions, IGNORED_BUILD_FILE_SUFFIX, newestMtime } from "./build-watcher.js";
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
  const state = { mtime: T0 as number | undefined, now: T0 + 1, idle: true, auto: true, restartCode: 0 as number | null, requests: 0 };
  const { log, lines } = recordingLog();
  const watcher = new BuildWatcher({
    home: "/unused",
    log,
    restartOnNewBuild: () => state.auto,
    pollMs: 1_000_000,
    now: () => state.now,
    newestMtime: async () => state.mtime,
    isIdle: () => state.idle,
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
    expect(f.watcher.getStatus()).toEqual({ pending: false, detectedAt: null, autoRestart: true, restarting: false });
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

  it("clears the in-flight flag and warns when the restart child fails, then tries again", async () => {
    const f = fixture();
    f.state.restartCode = 1;
    await f.watcher.start();
    f.state.mtime = T0 + 500;
    await f.advance(0);
    await f.advance(BUILD_SETTLE_MS);
    expect(f.state.requests).toBe(1);
    expect(f.watcher.getStatus().restarting).toBe(false);
    expect(f.lines.some((l) => l.level === "warn")).toBe(true);
    await f.advance(1);
    expect(f.state.requests).toBe(2);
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
