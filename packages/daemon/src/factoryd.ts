import path from "node:path";
import {
  APPROVE_PLAN_ERROR_CODE,
  ApprovePlanError,
  BACKLOG_ACTOR,
  DEFAULT_CONCURRENCY_LIMIT,
  DEFAULT_RESTART_ON_NEW_BUILD,
  DEFAULT_WEB_PORT,
  type RunEngine,
  type RunLabelSync,
  type SessionRunner,
  Store,
  WatcherManager,
  type WatcherStatus,
  ensureFactoryHome,
  loadGlobalConfig,
} from "@factory/core";
import { BuildWatcher, type BuildWatcherOptions, defaultBuildRoots, newestMtime } from "./build-watcher.js";
import { createBuildBackup, removeBuildBackup, runsFromBackup } from "./build-backup.js";
import { createAssignToFactory } from "./assign.js";
import { replayHeldWrites } from "./held-writes.js";
import { createEngine } from "./engine-host.js";
import { ConfigWatcher } from "./config-watcher.js";
import { type FactoryHttpServer, generateToken, loadOrCreateSessionSecret, startHttpServer } from "./http/index.js";
import { type InstanceInfo, acquireInstance, releaseInstance, writeInstanceAtomic } from "./instance.js";
import { type Logger, createLogger, logFilePath } from "./logger.js";
import { cleanupOrphans } from "./orphans.js";
import { runSubtaskCascade } from "./subtask-cascade.js";
import { ProjectStatusRegistry, type ProjectWatchTarget, syncProjects } from "./projects-sync.js";
import { DEFAULT_CLEANUP_TIMEOUT_MS, ShutdownRegistry, markRunningStepsInterrupted } from "./shutdown.js";
import { isIdle } from "./restart.js";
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
  watchers: ProjectWatchTarget & { stopAll(): Promise<void>; statusOf?(path: string): WatcherStatus };
  /** Processes queued runs; started after orphan cleanup and project sync. */
  engine: RunEngine;
  /** JSON API on 127.0.0.1; started after the engine. */
  http: FactoryHttpServer;
  /** Watches the dist folders for a build newer than the one running. */
  buildWatcher: BuildWatcher;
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
  watchers?: ProjectWatchTarget & { stopAll(): Promise<void>; statusOf?(path: string): WatcherStatus };
  /** Replaces the SDK session runner (tests). */
  runner?: SessionRunner;
  /** Replaces config.yml's webPort; 0 picks a free port (tests). */
  webPort?: number;
  /** Watches the dist folders and restarts onto a newer build; off unless set, so tests and embedded uses never spawn a restart (the CLI `start` sets it). */
  watchBuild?: boolean;
  /** Copy the running build to the backup when the watcher starts (default true; tests turn it off). */
  backupBuild?: boolean;
  /** Why the newer build was not used, when this factoryd runs from the backup of the previous build. */
  fallbackReason?: string;
  /** Overrides the build watcher (tests, with watchBuild): poll and settle times, dist roots, idle check and restart request. */
  buildWatcher?: Partial<Pick<BuildWatcherOptions, "pollMs" | "settleMs" | "roots" | "isIdle" | "requestRestart" | "checkBuild" | "spawnFn" | "cliPath">>;
}

/** Starts factoryd in this process. Throws InstanceAlreadyRunningError if a live instance holds the home. */
export async function startFactoryd(options: StartOptions): Promise<Factoryd> {
  const { home } = options;
  await ensureFactoryHome(home);
  const log = options.log ?? createLogger({ file: logFilePath(home), stdout: options.stdout });
  const version = options.version ?? (await resolveVersion());
  const instance: InstanceInfo = { pid: process.pid, version, startedAt: new Date().toISOString() };
  const { recoveredStale } = await acquireInstance(home, instance);
  if (recoveredStale) log.warn("recovered stale factoryd.json", { ...recoveredStale });

  const store = Store.open(path.join(home, STATE_DB_FILENAME));
  // No other factoryd owns the home, so a step still running was left by one that died without shutting down.
  // Orphan cleanup below still handles its recorded child pid; the engine resumes the run.
  const repaired = markRunningStepsInterrupted(store, log);
  if (repaired > 0) log.warn("steps left running by a dead factoryd marked interrupted", { count: repaired });
  const registry = new ShutdownRegistry();
  const config = new ConfigWatcher(home, log);
  const statusRegistry = new ProjectStatusRegistry();
  let engine: RunEngine | undefined;
  let runLabels: RunLabelSync | undefined;
  let adapterFor: ReturnType<typeof createEngine>["adapterFor"] | undefined;
  let http: FactoryHttpServer | undefined;
  let buildWatcher: BuildWatcher | undefined;
  const watchers =
    options.watchers ??
    new WatcherManager({
      store,
      factoryVersion: version,
      onApplied: ({ queuedRuns }) => {
        if (queuedRuns.length > 0) engine?.kick();
      },
      onPlanApprovedByHand: (run) => {
        engine?.approvePlan(run.id, BACKLOG_ACTOR).catch((err: unknown) => {
          // A repeat emission or a CLI approve can get there first; that run is already approved.
          if (err instanceof ApprovePlanError && err.code === APPROVE_PLAN_ERROR_CODE.notAwaitingPlan) return;
          log.error("could not approve the plan of a task moved by hand", { runId: run.id, error: err instanceof Error ? err.message : String(err) });
        });
      },
      onSubtaskCascade: (project, cascade) => {
        if (!adapterFor) return;
        void runSubtaskCascade({ project, cascade, backlogFor: adapterFor, log });
      },
      onMainBackOnBase: async (project, projectConfig) => {
        const adapter = adapterFor?.(project.mainPath, projectConfig.baseBranch);
        if (adapter) await replayHeldWrites(adapter, project.mainPath, log);
      },
      onError: (err) => log.error("project watcher error", { error: err instanceof Error ? err.message : String(err) }),
    });
  try {
    const loaded = await loadGlobalConfig(home);
    if (!loaded.ok) log.warn("config.yml is invalid", { errors: loaded.errors });
    let concurrencyLimit = loaded.ok ? loaded.value.concurrencyLimit : DEFAULT_CONCURRENCY_LIMIT;
    let restartOnNewBuild = loaded.ok ? loaded.value.restartOnNewBuild : DEFAULT_RESTART_ON_NEW_BUILD;
    ({ engine, runLabels, adapterFor } = createEngine({
      concurrencyLimit: () => concurrencyLimit,
      store,
      home,
      version,
      log,
      webPort: () => http!.port,
      runner: options.runner,
      ...(loaded.ok ? { budgets: loaded.value.budgets, models: loaded.value.models } : {}),
    }));
    const orphans = await cleanupOrphans(store, log);
    if (loaded.ok) await syncProjects(loaded.value, store, watchers, log, statusRegistry);
    // Binds the port before any run work starts, so a taken port fails startup cleanly.
    const token = generateToken();
    const sessionSecret = await loadOrCreateSessionSecret(home);
    buildWatcher = new BuildWatcher({
      home,
      log,
      restartOnNewBuild: () => restartOnNewBuild,
      isIdle: () => isIdle(home),
      ...(options.fallbackReason ? { initialError: `the newer build failed to start, so factoryd runs the previous build: ${options.fallbackReason}` } : {}),
      ...options.buildWatcher,
    });
    http = await startHttpServer({
      store,
      token,
      sessionSecret,
      home,
      projectStatuses: (mainPath) => statusRegistry.get(mainPath),
      isProjectConfigured: (mainPath) => statusRegistry.isConfigured(mainPath),
      watcherStatus: (mainPath) => watchers.statusOf?.(mainPath) ?? "not-watched",
      reply: (runId, text) => engine!.reply(runId, text),
      abort: (runId, actor) => engine!.abortRun(runId, actor),
      retry: (runId, actor) => engine!.retryRun(runId, actor),
      resume: (runId, actor, limits) => engine!.resumeRun(runId, actor, limits),
      approve: (runId, actor) => engine!.approveRun(runId, actor),
      approvePlan: (runId, actor) => engine!.approvePlan(runId, actor),
      sendBack: (runId, comment, actor) => engine!.sendBack(runId, comment, actor),
      resolveConflicts: (runId, comment, actor) => engine!.resolveMergeConflicts(runId, comment, actor),
      assignToFactory: createAssignToFactory((project, baseBranch) => adapterFor!(project.mainPath, baseBranch)),
      version,
      buildStatus: () => buildWatcher!.getStatus(),
      port: options.webPort ?? (loaded.ok ? loaded.value.webPort : DEFAULT_WEB_PORT),
      log,
    });
    await writeInstanceAtomic(home, { ...instance, port: http.port, token });
    buildWatcher.onChange((build) => http?.publishBuildStatus(build));
    if (options.watchBuild) {
      // The copy lets a later restart fall back to this build if the next one fails to start. It is made
      // before the watcher takes its baseline, and dropped when dist changed while copying (a build under way).
      if (!runsFromBackup() && options.backupBuild !== false) {
        const roots = options.buildWatcher?.roots ?? defaultBuildRoots();
        try {
          const before = await newestMtime(roots);
          await createBuildBackup(home, version);
          if ((await newestMtime(roots)) !== before) {
            await removeBuildBackup(home);
            log.warn("dist changed while backing up the running build; no backup kept");
          }
        } catch (err) {
          log.warn("could not back up the running build", { error: err instanceof Error ? err.message : String(err) });
        }
      }
      await buildWatcher.start();
      if (options.fallbackReason) log.warn("running the previous build after the newer one failed to start", { reason: options.fallbackReason });
    }
    // Resumes interrupted runs, then handles runs queued while factoryd was down.
    runLabels.start();
    engine.start();
    // Labels runs that sit parked across the restart, which produce no store change of their own.
    runLabels.reconcile().catch((err: unknown) => log.warn("run label reconcile failed", { error: err instanceof Error ? err.message : String(err) }));
    log.info("factoryd started", { pid: process.pid, version, home, port: http.port, orphansChecked: orphans.length });
    config.subscribe((result) => {
      if (!result.ok) return;
      restartOnNewBuild = result.value.restartOnNewBuild;
      if (result.value.concurrencyLimit !== concurrencyLimit) {
        concurrencyLimit = result.value.concurrencyLimit;
        engine?.kick();
      }
      syncProjects(result.value, store, watchers, log, statusRegistry).catch((err: unknown) =>
        log.error("project sync failed", { error: (err as Error).message }),
      );
    });
    config.start();
  } catch (err) {
    buildWatcher?.stop();
    await http?.close();
    await runLabels?.stop();
    await engine?.stop();
    await watchers.stopAll();
    store.close();
    await releaseInstance(home, process.pid);
    throw err;
  }
  const runEngine = engine!;
  const runLabelSync = runLabels!;
  const httpServer = http!;
  const watcher = buildWatcher!;
  registry.register("build-watcher", () => watcher.stop());
  registry.register("http-server", () => httpServer.close());
  registry.register("config-watcher", () => config.stop());
  registry.register("run-engine", () => runEngine.stop());
  registry.register("run-labels", () => runLabelSync.stop());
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
  return { home, store, log, registry, config, watchers, engine: runEngine, http: httpServer, buildWatcher: watcher, version, shutdown };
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
