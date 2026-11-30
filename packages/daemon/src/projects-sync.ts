import path from "node:path";
import { AUTO_COMMIT_WARNING_MESSAGE, type GlobalConfig, type Store, type WatchedProject, WARNING_KINDS, loadProjects } from "@factory/core";
import type { Logger } from "./logger.js";

/** The part of WatcherManager that project syncing needs. */
export interface ProjectWatchTarget {
  sync(projects: readonly WatchedProject[]): Promise<void>;
}

export interface ProjectSyncSummary {
  watched: string[];
  disabled: { path: string; errors: string[] }[];
}

/**
 * Loads every project listed in the global config. Valid projects are handed to the
 * watcher target (which upserts and enables them); invalid ones are recorded in the
 * store as disabled with their errors, so the web app can show why.
 */
export async function syncProjects(
  config: GlobalConfig,
  store: Store,
  target: ProjectWatchTarget,
  log: Logger,
): Promise<ProjectSyncSummary> {
  const results = await loadProjects(config.projects);
  const watched: WatchedProject[] = [];
  const disabled: ProjectSyncSummary["disabled"] = [];
  for (const result of results) {
    if (result.enabled) {
      watched.push({ path: result.path, config: result.config });
      const row = store.upsertProject({ mainPath: result.path, slug: path.basename(result.path), enabled: true });
      if (result.autoCommit) store.setProjectWarning(row.id, WARNING_KINDS.autoCommit, AUTO_COMMIT_WARNING_MESSAGE);
      else store.clearProjectWarning(row.id, WARNING_KINDS.autoCommit);
      continue;
    }
    const errors = result.errors.map((e) => `${e.file}${e.field ? ` ${e.field}` : ""}: ${e.message}`);
    const row = store.upsertProject({ mainPath: result.path, slug: path.basename(result.path), enabled: false });
    store.setProjectError(row.id, errors.join("; "));
    store.clearProjectWarning(row.id, WARNING_KINDS.autoCommit);
    disabled.push({ path: result.path, errors });
    log.warn("project disabled", { path: result.path, errors });
  }
  const configured = new Set(results.map((r) => r.path));
  for (const row of store.listProjects()) {
    if (!configured.has(row.mainPath) && row.enabled) store.setProjectEnabled(row.id, false);
  }
  for (const project of watched) {
    const row = store.getProjectByPath(project.path);
    if (row) store.setProjectError(row.id, null);
  }
  await target.sync(watched);
  log.info("projects synced", { watched: watched.map((p) => p.path), disabled: disabled.length });
  return { watched: watched.map((p) => p.path), disabled };
}
