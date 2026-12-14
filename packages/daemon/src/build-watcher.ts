import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { currentBuildCliPath, envWithoutBackupMarker, repoRootDir } from "./build-backup.js";
import { detachedOutPath, type SpawnFn, spawnDetachedCli } from "./detach.js";
import type { BuildStatus } from "./http/events.js";
import type { Logger } from "./logger.js";
import { RESTART_COMMAND_NAME, RESTART_WAIT_TIMEOUT_FLAG } from "./restart.js";

/** How often the dist folders are scanned for a newer build. */
export const BUILD_POLL_INTERVAL_MS = 30_000;
/** How long the newest mtime must stay unchanged before the build counts as finished (a half-written `pnpm -r build` does not trigger a restart). */
export const BUILD_SETTLE_MS = 10_000;
/** The wait the spawned `factory restart` gives running work before it gives up. */
export const BUILD_RESTART_WAIT_TIMEOUT = "30s";
/** Wait before the first retry after a failed restart or a build that does not start; doubles per failure up to the cap, and a newer build resets it. */
export const BUILD_RETRY_INITIAL_MS = 60_000;
export const BUILD_RETRY_MAX_MS = 30 * 60_000;
const BUILD_RETRY_FACTOR = 2;
/** The CLI command the start check runs; it loads every module and exits 0. */
const START_CHECK_COMMAND = "help";
/** Longest the start check of a new build may run. */
export const BUILD_CHECK_TIMEOUT_MS = 30_000;
const ERROR_TAIL_CHARS = 500;
/** Build output ignored when looking for the newest file: TypeScript's incremental cache is rewritten without changing the code. */
export const IGNORED_BUILD_FILE_SUFFIX = ".tsbuildinfo";
/** Dist folders of the packages factoryd runs from, relative to the repository root. */
export const BUILD_DIST_DIRS = ["packages/daemon/dist", "packages/core/dist", "packages/web/dist"];

/** The dist roots of the checkout this build came from (the real repository, also when running from the backup copy). */
export function defaultBuildRoots(): string[] {
  return BUILD_DIST_DIRS.map((dir) => path.join(repoRootDir(), dir));
}

/** Newest mtime (ms) of any file under the roots, or undefined when no root holds a file. Missing folders are skipped. */
export async function newestMtime(roots: string[]): Promise<number | undefined> {
  let newest: number | undefined;
  const visit = async (dir: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await visit(full);
      } else if (!entry.name.endsWith(IGNORED_BUILD_FILE_SUFFIX)) {
        try {
          const { mtimeMs } = await stat(full);
          if (newest === undefined || mtimeMs > newest) newest = mtimeMs;
        } catch {
          // The file vanished mid-scan (a build is rewriting it); the next poll sees it again.
        }
      }
    }
  };
  for (const root of roots) await visit(root);
  return newest;
}

/**
 * Runs `cli.js help` of the build on disk, which loads every module the CLI and factoryd need.
 * Resolves to undefined when it exits 0, otherwise to a one-line description of the failure.
 */
export function checkBuildStarts(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(process.execPath, [currentBuildCliPath(), START_CHECK_COMMAND], { timeout: BUILD_CHECK_TIMEOUT_MS }, (err, _stdout, stderr) => {
      if (!err) return resolve(undefined);
      const detail = stderr.trim().slice(-ERROR_TAIL_CHARS) || err.message;
      resolve(`the new build does not load: ${detail}`);
    });
  });
}

export interface BuildWatcherOptions {
  home: string;
  log: Logger;
  /** Read live on every poll, so editing config.yml takes effect without a restart. */
  restartOnNewBuild: () => boolean;
  /** A problem already known at start, such as a newer build that failed to start; cleared when a newer build appears. */
  initialError?: string;
  pollMs?: number;
  settleMs?: number;
  roots?: string[];
  now?: () => number;
  newestMtime?: (roots: string[]) => Promise<number | undefined>;
  /** True when no step is running; without it the watcher never restarts (factoryd passes the check `factory restart` waits on). */
  isIdle?: () => boolean | Promise<boolean>;
  /** Replaces the spawn of the restart child (tests). */
  spawnFn?: SpawnFn;
  /** The CLI the restart child runs; defaults to the build on disk in the repository. */
  cliPath?: string;
  /** Checks that the build on disk starts, before factoryd stops itself; resolves to a failure description or undefined. Defaults to running its `cli.js help`. */
  checkBuild?: () => Promise<string | undefined>;
  /** Starts the restart and resolves with the exit code of the child that runs it; defaults to a detached `factory restart`. */
  requestRestart?: () => Promise<number | null>;
}

/**
 * Notices when the build on disk is newer than the one factoryd started from. A build is
 * pending once the newest dist mtime passes the one seen at start; it is ready once that mtime
 * has stayed unchanged for the settle time. A ready build triggers one restart request when
 * auto-restart is on and no step is running.
 */
export class BuildWatcher {
  private readonly listeners = new Set<(status: BuildStatus) => void>();
  private readonly roots: string[];
  private readonly pollMs: number;
  private readonly settleMs: number;
  private readonly now: () => number;
  private readonly scan: (roots: string[]) => Promise<number | undefined>;
  private timer: NodeJS.Timeout | undefined;
  private baseline: number | undefined;
  private latest: number | undefined;
  private lastChangeAt = 0;
  private detectedAt: number | undefined;
  private restarting = false;
  private polling = false;
  private stopped = false;
  private lastPublished = "";
  private error: string | null;
  private retryAt = 0;
  private retryDelayMs = BUILD_RETRY_INITIAL_MS;

  constructor(private readonly options: BuildWatcherOptions) {
    this.error = options.initialError ?? null;
    this.roots = options.roots ?? defaultBuildRoots();
    this.pollMs = options.pollMs ?? BUILD_POLL_INTERVAL_MS;
    this.settleMs = options.settleMs ?? BUILD_SETTLE_MS;
    this.now = options.now ?? Date.now;
    this.scan = options.newestMtime ?? newestMtime;
  }

  /** Records the baseline build and starts polling. */
  async start(): Promise<void> {
    this.baseline = await this.scan(this.roots);
    this.latest = this.baseline;
    this.timer = setInterval(() => void this.poll(), this.pollMs);
    this.timer.unref();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  getStatus(): BuildStatus {
    return {
      pending: this.detectedAt !== undefined,
      detectedAt: this.detectedAt ?? null,
      autoRestart: this.options.restartOnNewBuild(),
      restarting: this.restarting,
      error: this.error,
    };
  }

  onChange(listener: (status: BuildStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** One scan and decision; exposed so tests can drive it without timers. */
  async poll(): Promise<void> {
    if (this.polling || this.stopped) return;
    this.polling = true;
    try {
      await this.check();
    } catch (err) {
      this.options.log.warn("build check failed", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      this.polling = false;
    }
  }

  private async check(): Promise<void> {
    const newest = await this.scan(this.roots);
    const now = this.now();
    if (newest !== undefined && (this.baseline === undefined || newest > this.baseline)) {
      if (newest !== this.latest) {
        this.latest = newest;
        this.lastChangeAt = now;
        this.error = null;
        this.retryAt = 0;
        this.retryDelayMs = BUILD_RETRY_INITIAL_MS;
      }
      if (this.detectedAt === undefined) {
        this.detectedAt = now;
        this.options.log.info("newer build on disk", { newestMtime: new Date(newest).toISOString() });
      }
    }
    this.publish();
    if (this.detectedAt === undefined || this.restarting) return;
    if (now - this.lastChangeAt < this.settleMs) return;
    if (!this.options.restartOnNewBuild()) return;
    const idle = await (this.options.isIdle ?? (() => false))();
    if (!idle) return;
    if (now < this.retryAt) return;
    const problem = await (this.options.checkBuild ?? checkBuildStarts)();
    if (problem !== undefined) {
      this.options.log.error("not restarting onto the newer build", { reason: problem });
      this.backOff(problem);
      return;
    }
    this.restarting = true;
    void this.restart();
  }

  /** Runs the restart request; `restarting` is already set so a second poll cannot start another. */
  private async restart(): Promise<void> {
    this.options.log.info("restarting onto newer build");
    this.publish();
    try {
      const request = this.options.requestRestart ?? (() => this.spawnRestart());
      const code = await request();
      if (code !== 0) this.restartFailed(`restart exited with code ${code}`);
    } catch (err) {
      this.restartFailed(err instanceof Error ? err.message : String(err));
    }
  }

  private restartFailed(reason: string): void {
    this.restarting = false;
    this.options.log.warn("restart onto newer build failed", { reason, output: detachedOutPath(this.options.home) });
    this.backOff(reason);
  }

  /** Records the failure for the status and waits longer before the next attempt. */
  private backOff(reason: string): void {
    this.error = reason;
    this.retryAt = this.now() + this.retryDelayMs;
    this.retryDelayMs = Math.min(this.retryDelayMs * BUILD_RETRY_FACTOR, BUILD_RETRY_MAX_MS);
    this.publish();
  }

  private async spawnRestart(): Promise<number | null> {
    const child = await spawnDetachedCli({
      home: this.options.home,
      cliPath: this.options.cliPath ?? currentBuildCliPath(),
      env: envWithoutBackupMarker(),
      ...(this.options.spawnFn ? { spawnFn: this.options.spawnFn } : {}),
      args: [RESTART_COMMAND_NAME, `--${RESTART_WAIT_TIMEOUT_FLAG}`, BUILD_RESTART_WAIT_TIMEOUT],
    });
    return new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolve(code));
    });
  }

  private publish(): void {
    const status = this.getStatus();
    const key = JSON.stringify(status);
    if (key === this.lastPublished) return;
    this.lastPublished = key;
    for (const listener of this.listeners) listener(status);
  }
}
