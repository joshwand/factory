import {
  BacklogAdapter,
  type Budgets,
  type EngineProject,
  type Models,
  type Project,
  RunEngine,
  RunLabelSync,
  SdkSessionRunner,
  type SessionRunner,
  type Store,
  budgetsSchema,
  loadProject,
  modelsSchema,
} from "@factory/core";
import type { Logger } from "./logger.js";

export interface EngineHostOptions {
  store: Store;
  home: string;
  version: string;
  log: Logger;
  /** The port the HTTP server listens on, read when the engine builds a run page link; the server binds after the engine is built. */
  webPort: () => number;
  budgets?: Budgets;
  models?: Models;
  /** The global cap on runs in flight, read at every scheduling pass; defaults to the config default. */
  concurrencyLimit?: () => number;
  /** Replaces the SDK session runner (tests). */
  runner?: SessionRunner;
}

/**
 * Builds the run engine for factoryd. A project is loaded from its main checkout each time it is
 * resolved, so edits to factory.yml apply from the next run step; the backlog adapter (and its
 * write queue of held writes) is kept per checkout and base branch. The run label sync shares
 * those adapters, so its writes queue behind the engine's and are held with them.
 */
export function createEngine(options: EngineHostOptions): {
  engine: RunEngine;
  runLabels: RunLabelSync;
  /** The per-checkout adapter the engine writes through, so other writers share its queue and mutex. */
  adapterFor: (projectPath: string, baseBranch: string) => BacklogAdapter;
} {
  const { store, log } = options;
  const adapters = new Map<string, BacklogAdapter>();
  const adapterFor = (projectPath: string, baseBranch: string): BacklogAdapter => {
    const key = `${projectPath}\0${baseBranch}`;
    let adapter = adapters.get(key);
    if (!adapter) {
      adapter = new BacklogAdapter({
        projectPath,
        baseBranch,
        onDroppedWrite: ({ op, reason }) =>
          log.warn("dropped a held plan write because its task cannot be read", { kind: op.kind, taskId: op.taskId, reason }),
      });
      adapters.set(key, adapter);
    }
    return adapter;
  };
  const resolveProject = async (project: Project): Promise<EngineProject | undefined> => {
    const loaded = await loadProject(project.mainPath);
    if (!loaded.enabled) {
      log.warn("project unavailable to the engine", { path: project.mainPath, errors: loaded.errors.map((e) => e.message) });
      return undefined;
    }
    return {
      path: loaded.path,
      config: loaded.config,
      backlogDir: loaded.backlogDir,
      backlog: adapterFor(loaded.path, loaded.config.baseBranch),
    };
  };
  const runLabels = new RunLabelSync({
    store,
    backlogFor: async (project) => (await resolveProject(project))?.backlog,
    warn: (message, fields) => log.warn(message, fields),
  });
  const engine = new RunEngine({
    store,
    runner: options.runner ?? new SdkSessionRunner({ store }),
    factoryHome: options.home,
    factoryVersion: options.version,
    webPort: options.webPort,
    ...(options.concurrencyLimit ? { concurrencyLimit: options.concurrencyLimit } : {}),
    budgets: options.budgets ?? budgetsSchema.parse({}),
    models: options.models ?? modelsSchema.parse({}),
    log: (message) => log.warn(message),
    logger: log,
    resolveProject,
  });
  return { engine, runLabels, adapterFor };
}
