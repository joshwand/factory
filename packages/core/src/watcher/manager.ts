import { basename } from "node:path";
import type { ProjectConfig } from "../config/index.js";
import type { Store } from "../store/index.js";
import { ProjectWatcher, type ProjectWatcherOptions } from "./project-watcher.js";

/** An enabled project the manager should watch. */
export interface WatchedProject {
  path: string;
  config: ProjectConfig;
  /** Defaults to the directory name of the main checkout. */
  slug?: string;
}

export type WatcherManagerOptions = Pick<
  ProjectWatcherOptions,
  "backlogExecutable" | "mutex" | "restartBaseMs" | "restartMaxMs" | "baseCheckIntervalMs" | "onApplied" | "onPlanApprovedByHand" | "onSubtaskCascade" | "onError" | "onMainBackOnBase"
> & {
  store: Store;
  factoryVersion: string;
};

interface Entry {
  watcher: ProjectWatcher;
  configKey: string;
}

/** Watch state of a project: child alive, restarting after an exit, or no watcher at all. */
export type WatcherStatus = "running" | "down" | "not-watched";

/** Starts and stops one watcher per enabled project as the project list changes. */
export class WatcherManager {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly options: WatcherManagerOptions) {}

  get watchedPaths(): string[] {
    return [...this.entries.keys()];
  }

  getWatcher(path: string): ProjectWatcher | undefined {
    return this.entries.get(path)?.watcher;
  }

  /** Watch state of the project at `path`, from the live watcher and its child process. */
  statusOf(path: string): WatcherStatus {
    const watcher = this.entries.get(path)?.watcher;
    if (!watcher) return "not-watched";
    return watcher.childAlive ? "running" : "down";
  }

  /**
   * Makes the running watchers match `projects`: starts new ones, stops removed ones and
   * pushes changed config into existing ones.
   */
  async sync(projects: readonly WatchedProject[]): Promise<void> {
    const wanted = new Map(projects.map((p) => [p.path, p]));
    const stops: Promise<void>[] = [];
    for (const [path, entry] of this.entries) {
      if (!wanted.has(path)) {
        this.entries.delete(path);
        stops.push(entry.watcher.stop());
      }
    }
    const updates: Promise<void>[] = [];
    for (const project of wanted.values()) {
      const configKey = JSON.stringify(project.config);
      const existing = this.entries.get(project.path);
      if (existing) {
        if (existing.configKey !== configKey) {
          existing.configKey = configKey;
          updates.push(existing.watcher.updateConfig(project.config));
        }
        continue;
      }
      const row = this.options.store.upsertProject({
        mainPath: project.path,
        slug: project.slug ?? basename(project.path),
        enabled: true,
      });
      const watcher = new ProjectWatcher({ ...this.options, project: row, config: project.config });
      this.entries.set(project.path, { watcher, configKey });
      watcher.start();
    }
    await Promise.all([...stops, ...updates]);
  }

  async stopAll(): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    await Promise.all(entries.map((e) => e.watcher.stop()));
  }
}
