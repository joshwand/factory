import path from "node:path";
import { type RunEngine, type SessionRunner, Store, WatcherManager, ensureFactoryHome, loadGlobalConfig } from "@factory/core";
import { createEngine } from "./engine-host.js";
import { ConfigWatcher } from "./config-watcher.js";
import { acquireInstance, releaseInstance } from "./instance.js";
import { type Logger, createLogger, logFilePath } from "./logger.js";
import { cleanupOrphans } from "./orphans.js";
import { type ProjectWatchTarget, syncProjects } from "./projects-sync.js";
import { DEFAULT_CLEANUP_TIMEOUT_MS, ShutdownRegistry, markRunningStepsInterrupted } from "./shutdown.js";
import { resolveVersion } from "./version.js";

export const STATE_DB_FILENAME = "state.db";

export interface Factoryd {
  home: string;
  store: Store;
  log: Logger;
  registry: ShutdownRegistry;
  /** Emits a Result<GlobalConfig> whenever config.yml changes on disk. */
  config: ConfigWatcher;
  /** One backlog watcher per enabled project; re-synced when config.yml changes. */
  watchers: ProjectWatchTarget & { stopAll(): Promise<void> };
  /** Processes queued runs; started after orphan cleanup and project sync. */
  engine: RunEngine;
  version: string;
  /** Marks running steps interrupted, runs cleanup callbacks, releases the instance file. Idempotent. */
  shutdown(): Promise<void>;
}

export interface StartOptions {
  home: string;
  stdout?: boolean;
  version?: string;
  cleanupTimeoutMs?: number;
  log?: Logger;
  /** Replaces the WatcherManager (tests). */
  watchers?: ProjectWatchTarget & { stopAll(): Promise<void> };
  /** Replaces the SDK session runner (tests). */
  runner?: SessionRunner;
}

/** Starts factoryd in this process. Throws InstanceAlreadyRunningError if a live instance holds the home. */
export async function startFactoryd(options: StartOptions): Promise<Factoryd> {
  const { home } = options;
  await ensureFactoryHome(home);
  const log = options.log ?? createLogger({ file: logFilePath(home), stdout: options.stdout });
  const version = options.version ?? (await resolveVersion());
  const { recoveredStale } = await acquireInstance(home, {
    pid: process.pid,
    version,
    startedAt: new Date().toISOString(),
  });
  if (recoveredStale) log.warn("recovered stale factoryd.json", { ...recoveredStale });

  const store = Store.open(path.join(home, STATE_DB_FILENAME));
  const registry = new ShutdownRegistry();
  const config = new ConfigWatcher(home, log);
  let engine: RunEngine | undefined;
  const watchers =
    options.watchers ??
    new WatcherManager({
      store,
      factoryVersion: version,
      onApplied: ({ queuedRuns }) => {
        if (queuedRuns.length > 0) engine?.kick();
      },
      onError: (err) => log.error("project watcher error", { error: err instanceof Error ? err.message : String(err) }),
    });
  try {
    const loaded = await loadGlobalConfig(home);
    if (!loaded.ok) log.warn("config.yml is invalid", { errors: loaded.errors });
    engine = createEngine({
      store,
      home,
      version,
      log,
      runner: options.runner,
      ...(loaded.ok ? { budgets: loaded.value.budgets, models: loaded.value.models } : {}),
    });
    const orphans = await cleanupOrphans(store, log);
    if (loaded.ok) await syncProjects(loaded.value, store, watchers, log);
    // Resumes interrupted runs, then handles runs queued while factoryd was down.
    engine.start();
    log.info("factoryd started", { pid: process.pid, version, home, orphansChecked: orphans.length });
    config.subscribe((result) => {
      if (!result.ok) return;
      syncProjects(result.value, store, watchers, log).catch((err: unknown) =>
        log.error("project sync failed", { error: (err as Error).message }),
      );
    });
    config.start();
  } catch (err) {
    await engine?.stop();
    await watchers.stopAll();
    store.close();
    await releaseInstance(home, process.pid);
    throw err;
  }
  const runEngine = engine!;
  registry.register("config-watcher", () => config.stop());
  registry.register("run-engine", () => runEngine.stop());
  registry.register("project-watchers", () => watchers.stopAll());

  let shuttingDown: Promise<void> | undefined;
  const shutdown = (): Promise<void> => {
    shuttingDown ??= (async () => {
      log.info("factoryd shutting down");
      const interrupted = markRunningStepsInterrupted(store, log);
      log.info("running steps interrupted", { count: interrupted });
      await registry.runAll(options.cleanupTimeoutMs ?? DEFAULT_CLEANUP_TIMEOUT_MS, log);
      store.close();
      await releaseInstance(home, process.pid);
      log.info("factoryd stopped");
    })();
    return shuttingDown;
  };
  return { home, store, log, registry, config, watchers, engine: runEngine, version, shutdown };
}

/** SIGTERM and SIGINT run the graceful shutdown, then exit 0. */
export function installSignalHandlers(daemon: Factoryd): void {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      daemon.log.info("signal received", { signal });
      void daemon.shutdown().then(
        () => process.exit(0),
        (err: unknown) => {
          daemon.log.error("shutdown failed", { error: (err as Error).message });
          process.exit(1);
        },
      );
    });
  }
}
