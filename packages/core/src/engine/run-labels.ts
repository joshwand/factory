import type { WriteResult } from "../backlog/adapter.js";
import type { Project, Store, StoreChange } from "../store/index.js";
import { RUN_LABEL_PREFIX, RUN_LABEL_TERMINAL_STATES } from "./constants.js";

/** How long the sync waits for the backlog CLI to read a task before giving up on that label write. */
export const RUN_LABEL_READ_TIMEOUT_MS = 10_000;

/** The slice of the backlog adapter the label sync uses. */
export interface RunLabelBacklog {
  listTasks(): Promise<readonly { id: string; labels: readonly string[] }[]>;
  getTask(taskId: string, options?: { timeoutMs?: number }): Promise<{ labels: readonly string[] }>;
  setLabels(taskId: string, labels: { add: readonly string[]; remove: readonly string[] }): Promise<WriteResult>;
}

export interface RunLabelSyncOptions {
  store: Store;
  /** The backlog of a project's main checkout, or undefined when the project is unavailable. */
  backlogFor: (project: Project) => Promise<RunLabelBacklog | undefined>;
  warn: (message: string, fields?: Record<string, unknown>) => void;
}

/** The label that names a run state, such as `factory:plan`. */
export function runLabel(state: string): string {
  return `${RUN_LABEL_PREFIX}${state}`;
}

/** The labels the task should have changed to match `wanted` (or to carry no run label when undefined). */
export function runLabelChange(current: readonly string[], wanted: string | undefined): { add: string[]; remove: string[] } {
  const own = current.filter((label) => label.startsWith(RUN_LABEL_PREFIX));
  return {
    add: wanted !== undefined && !own.includes(wanted) ? [wanted] : [],
    remove: own.filter((label) => label !== wanted),
  };
}

interface TaskSlot {
  running: boolean;
  dirty: boolean;
}

/**
 * Keeps one `factory:<run state>` label on each task that has an open run, and removes it when the
 * run ends. It watches the store, so runs the watcher creates and closes are covered as well as the
 * engine's own transitions. Writes for a task run one at a time, and each one reads the newest
 * state, so a quick series of states produces at most one write per pass. Labels without the
 * prefix are never touched. A failed write is logged and dropped; it never reaches the engine.
 */
export class RunLabelSync {
  private readonly slots = new Map<string, TaskSlot>();
  private readonly passes = new Set<Promise<void>>();
  private unsubscribe: (() => void) | undefined;

  constructor(private readonly options: RunLabelSyncOptions) {}

  /** Starts following run changes. Call `reconcile` once as well to cover runs that exist already. */
  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.options.store.onChange((change) => this.onChange(change));
  }

  /** Stops following changes and waits for the writes in progress. */
  async stop(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    await this.idle();
  }

  /** Resolves when no label write is in progress or pending. */
  async idle(): Promise<void> {
    while (this.passes.size > 0) await Promise.all([...this.passes]);
  }

  /**
   * Syncs the label of every task with an open run, and clears run labels left on tasks that have no
   * open run. It reads each project's task list once, so it costs one backlog call per project plus
   * one per task that needs a change check.
   */
  async reconcile(): Promise<void> {
    const { store, backlogFor, warn } = this.options;
    for (const project of store.listProjects()) {
      try {
        const backlog = await backlogFor(project);
        if (!backlog) continue;
        const withLabel = (await backlog.listTasks()).filter((task) => task.labels.some((l) => l.startsWith(RUN_LABEL_PREFIX)));
        const tasks = new Set([...withLabel.map((task) => task.id), ...store.listOpenRuns(project.id).map((run) => run.taskId)]);
        for (const taskId of tasks) this.schedule(project.id, taskId);
      } catch (err) {
        warn("could not reconcile the run labels of a project", { project: project.slug, error: err instanceof Error ? err.message : String(err) });
      }
    }
    await this.idle();
  }

  private onChange(change: StoreChange): void {
    if (change.kind !== "run" || change.projectId === undefined || change.taskId === undefined) return;
    this.schedule(change.projectId, change.taskId);
  }

  private schedule(projectId: number, taskId: string): void {
    const key = slotKey(projectId, taskId);
    let slot = this.slots.get(key);
    if (!slot) {
      slot = { running: false, dirty: false };
      this.slots.set(key, slot);
    }
    slot.dirty = true;
    if (slot.running) return;
    slot.running = true;
    const pass = this.drain(key, slot, projectId, taskId).finally(() => this.passes.delete(pass));
    this.passes.add(pass);
  }

  private async drain(key: string, slot: TaskSlot, projectId: number, taskId: string): Promise<void> {
    try {
      while (slot.dirty) {
        slot.dirty = false;
        await this.syncTask(projectId, taskId);
      }
    } finally {
      slot.running = false;
      this.slots.delete(key);
    }
  }

  private async syncTask(projectId: number, taskId: string): Promise<void> {
    const { store, backlogFor, warn } = this.options;
    try {
      const project = store.getProject(projectId);
      if (!project) return;
      const open = store.getOpenRun(projectId, taskId);
      const wanted = open && !RUN_LABEL_TERMINAL_STATES.includes(open.state) ? runLabel(open.state) : undefined;
      const backlog = await backlogFor(project);
      if (!backlog) return;
      const task = await backlog.getTask(taskId, { timeoutMs: RUN_LABEL_READ_TIMEOUT_MS });
      const change = runLabelChange(task.labels, wanted);
      if (change.add.length === 0 && change.remove.length === 0) return;
      await backlog.setLabels(taskId, change);
    } catch (err) {
      warn("could not update the run label on the task", { taskId, error: err instanceof Error ? err.message : String(err) });
    }
  }
}

function slotKey(projectId: number, taskId: string): string {
  return `${projectId}\0${taskId}`;
}
