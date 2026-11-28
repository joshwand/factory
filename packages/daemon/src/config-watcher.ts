import { type FSWatcher, watch } from "node:fs";
import { GLOBAL_CONFIG_FILENAME, type GlobalConfig, type Result, loadGlobalConfig } from "@factory/core";
import { type Logger, silentLogger } from "./logger.js";

export const CONFIG_DEBOUNCE_MS = 200;

export type ConfigListener = (config: Result<GlobalConfig>) => void;

/**
 * Watches the factory home directory (so editors that replace the file are seen),
 * debounces events for config.yml, reloads it and notifies subscribers with the
 * load result. An invalid config is delivered as a failed Result, not swallowed.
 */
export class ConfigWatcher {
  private readonly listeners = new Set<ConfigListener>();
  private watcher: FSWatcher | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly home: string,
    private readonly log: Logger = silentLogger,
    private readonly debounceMs: number = CONFIG_DEBOUNCE_MS,
  ) {}

  /** Returns an unsubscribe function. */
  subscribe(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.watcher) return;
    this.watcher = watch(this.home, (_event, filename) => {
      if (filename !== null && filename !== GLOBAL_CONFIG_FILENAME) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.reload(), this.debounceMs);
    });
  }

  stop(): void {
    clearTimeout(this.timer);
    this.watcher?.close();
    this.watcher = undefined;
  }

  private async reload(): Promise<void> {
    const result = await loadGlobalConfig(this.home);
    if (result.ok) this.log.info("config.yml reloaded", { projects: result.value.projects });
    else this.log.warn("config.yml reload failed", { errors: result.errors });
    for (const listener of this.listeners) {
      try {
        listener(result);
      } catch (err) {
        this.log.error("config listener threw", { error: (err as Error).message });
      }
    }
  }
}
