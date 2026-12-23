import { type ChildProcess, spawn } from "node:child_process";
import { backlogEnv, resolveBacklogExecutable } from "../backlog/exec.js";
import { taskListEnvelopeSchema, type TaskSummary } from "../backlog/schemas.js";
import type { ProjectConfig } from "../config/index.js";
import { getMainCheckoutStatus } from "../git/worktrees.js";
import type { KeyedMutex } from "../util/keyed-mutex.js";
import type { Project, Run, Store, StoredEvent } from "../store/index.js";
import { applyTaskList, type MainStatus, type SubtaskCascade } from "./evaluate.js";
import { JsonDocumentSplitter } from "./stream.js";
import type { TaskChange } from "./diff.js";

export const WATCH_ARGS: readonly string[] = ["task", "list", "--json", "--watch"];
export const DEFAULT_RESTART_BASE_MS = 500;
export const DEFAULT_RESTART_MAX_MS = 30_000;
export const DEFAULT_BASE_CHECK_INTERVAL_MS = 5_000;
const STDERR_TAIL_CHARS = 2_000;

export interface ProjectWatcherOptions {
  store: Store;
  project: Project;
  config: ProjectConfig;
  factoryVersion: string;
  /** Defaults to the binary next to process.execPath. */
  backlogExecutable?: string;
  mutex?: KeyedMutex;
  restartBaseMs?: number;
  restartMaxMs?: number;
  /** How often the base-branch status is re-checked for runs held while off base. */
  baseCheckIntervalMs?: number;
  /** Called after each applied emission that changed something or queued a run. */
  onApplied?: (result: { project: Project; changes: TaskChange[]; events: StoredEvent[]; queuedRuns: Run[] }) => void;
  /** Called for each open run in awaiting-plan whose task is in the active status; approve its plan (the actor is the Backlog status move). */
  onPlanApprovedByHand?: (run: Run) => void;
  /** Called once for each parent that newly entered ready with subtasks to queue: assign them the trigger assignee and move them to ready. */
  onSubtaskCascade?: (project: Project, cascade: SubtaskCascade) => void;
  onError?: (error: unknown) => void;
  /** Called when the main checkout is seen back on its base branch after being off it; replay held Backlog writes here. */
  onMainBackOnBase?: (project: Project, config: ProjectConfig) => Promise<void> | void;
}

/** Watches one project's main checkout through a `backlog task list --json --watch` child. */
export class ProjectWatcher {
  private config: ProjectConfig;
  private child: ChildProcess | undefined;
  private stopped = true;
  private restartTimer: NodeJS.Timeout | undefined;
  private baseTimer: NodeJS.Timeout | undefined;
  private failures = 0;
  private lastTasks: TaskSummary[] | undefined;
  private chain: Promise<void> = Promise.resolve();
  private lastOnBase: boolean | undefined;

  constructor(private readonly options: ProjectWatcherOptions) {
    this.config = options.config;
  }

  get project(): Project {
    return this.options.project;
  }

  get running(): boolean {
    return !this.stopped;
  }

  /** True while the `backlog --watch` child process is alive (false while stopped or waiting to restart). */
  get childAlive(): boolean {
    return !this.stopped && this.child !== undefined;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.spawnChild();
    const interval = this.options.baseCheckIntervalMs ?? DEFAULT_BASE_CHECK_INTERVAL_MS;
    this.baseTimer = setInterval(() => void this.recheckBase(), interval);
    this.baseTimer.unref();
  }

  /** Stops the child and timers, then waits for queued emissions to finish applying. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.restartTimer);
    clearInterval(this.baseTimer);
    const child = this.child;
    this.child = undefined;
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      await exited;
    }
    await this.chain;
  }

  /** Swaps in changed project config and re-evaluates against the last known tasks. */
  async updateConfig(config: ProjectConfig): Promise<void> {
    this.config = config;
    await this.enqueue(() => this.evaluateLast());
  }

  /** Applies one full task list (what each watch emission contains). */
  applyEmission(tasks: TaskSummary[]): Promise<void> {
    return this.enqueue(async () => {
      this.lastTasks = tasks;
      const mainStatus = await this.readMainStatus();
      await this.noteBase(mainStatus.onBase);
      this.report(applyTaskList(this.applyInput(tasks, mainStatus, true)));
    });
  }

  private applyInput(tasks: TaskSummary[], mainStatus: MainStatus, diff: boolean) {
    return {
      store: this.options.store,
      projectId: this.options.project.id,
      config: this.config,
      tasks,
      mainStatus,
      factoryVersion: this.options.factoryVersion,
      diff,
    };
  }

  private report(result: ReturnType<typeof applyTaskList>): void {
    if (result.events.length > 0) this.options.onApplied?.({ project: this.options.project, ...result });
    for (const run of result.planApprovals) this.options.onPlanApprovedByHand?.(run);
    for (const cascade of result.cascades) this.options.onSubtaskCascade?.(this.options.project, cascade);
  }

  /** Records the base status; when main has just returned to its base branch, lets the owner replay writes held while it was away. */
  private async noteBase(onBase: boolean): Promise<void> {
    const returned = this.lastOnBase === false && onBase;
    this.lastOnBase = onBase;
    if (!returned || !this.options.onMainBackOnBase) return;
    try {
      await this.options.onMainBackOnBase(this.options.project, this.config);
    } catch (error) {
      this.options.onError?.(error);
    }
  }

  private enqueue(fn: () => Promise<void>): Promise<void> {
    const next = this.chain.then(fn).catch((error: unknown) => this.fail(error));
    this.chain = next;
    return next;
  }

  private fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.options.store.setProjectError(this.options.project.id, `watcher: ${message}`);
    this.options.onError?.(error);
  }

  private async readMainStatus(): Promise<MainStatus> {
    const status = await getMainCheckoutStatus({
      mainCheckout: this.options.project.mainPath,
      baseBranch: this.config.baseBranch,
      mutex: this.options.mutex,
    });
    return { onBase: status.onBase, currentBranch: status.currentBranch };
  }

  private async evaluateLast(): Promise<void> {
    if (!this.lastTasks) return;
    const mainStatus = await this.readMainStatus();
    await this.noteBase(mainStatus.onBase);
    this.report(applyTaskList(this.applyInput(this.lastTasks, mainStatus, false)));
  }

  /** Re-evaluates the trigger when the main checkout's base status changed since the last check. */
  private async recheckBase(): Promise<void> {
    if (this.stopped || !this.lastTasks) return;
    await this.enqueue(async () => {
      const mainStatus = await this.readMainStatus();
      if (mainStatus.onBase === this.lastOnBase && mainStatus.onBase) return;
      await this.noteBase(mainStatus.onBase);
      if (!this.lastTasks) return;
      this.report(applyTaskList(this.applyInput(this.lastTasks, mainStatus, false)));
    });
  }

  private spawnChild(): void {
    const { project } = this.options;
    const executable = this.options.backlogExecutable ?? resolveBacklogExecutable();
    const child = spawn(executable, [...WATCH_ARGS], {
      cwd: project.mainPath,
      env: { ...process.env, ...backlogEnv(project.mainPath) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    const startedAt = Date.now();
    const splitter = new JsonDocumentSplitter();
    let stderrTail = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      for (const doc of splitter.push(chunk)) this.handleDocument(doc);
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
    });
    child.on("error", (error) => {
      if (this.child === child) this.scheduleRestart(`spawn failed: ${error.message}`);
    });
    child.on("exit", (code, signal) => {
      if (this.child !== child) return;
      if (Date.now() - startedAt > (this.options.restartMaxMs ?? DEFAULT_RESTART_MAX_MS)) this.failures = 0;
      const detail = stderrTail.trim();
      this.scheduleRestart(`exited (${signal ?? code})${detail ? `: ${detail}` : ""}`);
    });
  }

  private handleDocument(doc: string): void {
    let tasks: TaskSummary[];
    try {
      tasks = taskListEnvelopeSchema.parse(JSON.parse(doc)).tasks;
    } catch (error) {
      this.fail(error);
      return;
    }
    void this.applyEmission(tasks).then(() => {
      if (!this.stopped) this.options.store.setProjectError(this.options.project.id, null);
    });
  }

  private scheduleRestart(reason: string): void {
    this.child = undefined;
    if (this.stopped) return;
    this.options.store.setProjectError(this.options.project.id, `backlog watch ${reason}`);
    const base = this.options.restartBaseMs ?? DEFAULT_RESTART_BASE_MS;
    const max = this.options.restartMaxMs ?? DEFAULT_RESTART_MAX_MS;
    const delay = Math.min(max, base * 2 ** this.failures);
    this.failures++;
    this.restartTimer = setTimeout(() => {
      if (!this.stopped) this.spawnChild();
    }, delay);
  }
}
