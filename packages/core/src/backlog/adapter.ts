import { realpath } from "node:fs/promises";
import type { z } from "zod";
import { mainCheckoutMutex, type KeyedMutex } from "../util/keyed-mutex.js";
import { BacklogCheckoutError, BacklogCommandError, BacklogLockError, BacklogParseError } from "./errors.js";
import { backlogEnv, defaultExec, resolveBacklogExecutable, type ExecFn, type ExecResult } from "./exec.js";
import {
  flushWriteQueue,
  InMemoryWriteQueue,
  type FlushResult,
  type QueuedWrite,
  type WriteOp,
  type WriteQueue,
} from "./queue.js";
import { numberItems, type NumberedItem } from "../engine/task-items.js";
import { mergeRunPlan } from "./plan.js";
import {
  taskListEnvelopeSchema,
  taskViewEnvelopeSchema,
  type TaskDetail,
  type TaskSummary,
} from "./schemas.js";

/**
 * Text the CLI prints (and exits non-zero with) when another process holds the task
 * lock. `backlog task edit` has no --json mode and uses the same exit code (1) for
 * every failure, so this message is the only signal that separates a collision.
 */
export const LOCK_COLLISION_MESSAGE = "is being modified by another process";

/** Matches the line `backlog task create --plain` prints for the new task: `Task <id> - <title>`. */
export const CREATED_TASK_LINE = /^Task (\S+) - /m;

export interface NewTaskInput {
  title: string;
  description: string;
  labels?: readonly string[];
  /** Ids of tasks the new task depends on. */
  dependsOn?: readonly string[];
}

export interface RetryPolicy {
  /** Total attempts including the first. */
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  factor: number;
  /** Each delay is multiplied by a random value in [1 - jitter, 1]. */
  jitter: number;
}

export const DEFAULT_LOCK_RETRY: RetryPolicy = {
  maxAttempts: 8,
  initialDelayMs: 50,
  maxDelayMs: 1000,
  factor: 2,
  jitter: 0.5,
};

export interface TaskListFilter {
  status?: readonly string[];
  excludeStatus?: readonly string[];
  assignee?: string;
  unassigned?: boolean;
  labels?: readonly string[];
  parent?: string;
  ready?: boolean;
  search?: string;
}

export type WriteResult = { status: "applied" } | { status: "held"; held: QueuedWrite; branch: string };

export interface BacklogAdapterOptions {
  /** Absolute path of the project's main checkout. */
  projectPath: string;
  /** The branch the main checkout must be on for writes to run. */
  baseBranch: string;
  queue?: WriteQueue;
  mutex?: KeyedMutex;
  exec?: ExecFn;
  /** Executable to run; defaults to the backlog binary next to the running node. */
  backlogExecutable?: string;
  retry?: Partial<RetryPolicy>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Called when a held merge-plan write is dropped because its task cannot be read. */
  onDroppedWrite?: (info: { op: WriteOp; reason: string }) => void;
  /** Called before each lock-collision retry sleep. */
  onLockRetry?: (info: { args: readonly string[]; attempt: number; delayMs: number; stderr: string }) => void;
}

/** The result of a write that turned out to have nothing to change. */
const NO_COMMAND_RESULT: ExecResult = { exitCode: 0, stdout: "", stderr: "" };

/** Subject of the commit factory makes on the base branch when it changes a task's acceptance criteria; the task id follows. */
export const CRITERIA_COMMIT_SUBJECT = "factory: update acceptance criteria of";

/** Subject of the commit factory makes on the base branch when it changes a task's Definition of Done; the task id follows. */
export const DOD_COMMIT_SUBJECT = "factory: update definition of done of";

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class BacklogAdapter {
  readonly queue: WriteQueue;
  private readonly projectPath: string;
  private readonly baseBranch: string;
  private readonly mutex: KeyedMutex;
  private readonly exec: ExecFn;
  private readonly executable: string;
  private readonly retry: RetryPolicy;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly onLockRetry: BacklogAdapterOptions["onLockRetry"];
  private readonly onDroppedWrite: BacklogAdapterOptions["onDroppedWrite"];

  constructor(options: BacklogAdapterOptions) {
    this.projectPath = options.projectPath;
    this.baseBranch = options.baseBranch;
    this.queue = options.queue ?? new InMemoryWriteQueue();
    this.mutex = options.mutex ?? mainCheckoutMutex;
    this.exec = options.exec ?? defaultExec;
    this.executable = options.backlogExecutable ?? resolveBacklogExecutable();
    this.retry = { ...DEFAULT_LOCK_RETRY, ...options.retry };
    this.sleep = options.sleep ?? delay;
    this.random = options.random ?? Math.random;
    this.onLockRetry = options.onLockRetry;
    this.onDroppedWrite = options.onDroppedWrite;
  }

  // ---- reads ----

  async listTasks(filter: TaskListFilter = {}): Promise<TaskSummary[]> {
    const args = ["task", "list", "--json", ...listFilterArgs(filter)];
    const stdout = await this.withCheckout(async () => (await this.runChecked(args)).stdout);
    return parseEnvelope(args, stdout, taskListEnvelopeSchema).tasks;
  }

  /** Reads one task. `timeoutMs` kills a hung CLI and rejects with ExecTimeoutError. */
  async getTask(taskId: string, options?: { timeoutMs?: number }): Promise<TaskDetail> {
    return this.withCheckout(() => this.readTask(taskId, options?.timeoutMs));
  }

  // ---- writes ----

  setStatus(taskId: string, status: string): Promise<WriteResult> {
    return this.write({ kind: "set-status", taskId, status });
  }

  /**
   * Assigns the assignee and moves the task to the ready status, re-reading the task inside the write (also when
   * a held write is replayed) and skipping it when it now has another assignee or is in one of `leaveAloneStatuses`.
   */
  queueSubtask(taskId: string, options: { assignee: string; readyStatus: string; leaveAloneStatuses: readonly string[] }): Promise<WriteResult> {
    return this.write({ kind: "queue-subtask", taskId, ...options });
  }

  /** Replaces all assignees; an empty list clears them. */
  setAssignees(taskId: string, assignees: readonly string[]): Promise<WriteResult> {
    return this.write({ kind: "set-assignees", taskId, assignees });
  }

  addComment(taskId: string, text: string, author: string): Promise<WriteResult> {
    return this.write({ kind: "add-comment", taskId, text, author });
  }

  /** Replaces the task's Implementation Plan. */
  setPlan(taskId: string, text: string): Promise<WriteResult> {
    return this.write({ kind: "set-plan", taskId, text });
  }

  /**
   * Records one run's verification plan under its own heading. The merge with the task's current
   * plan happens when the write is applied, so held writes and operator edits made meanwhile are kept.
   */
  mergePlan(taskId: string, runId: number, text: string): Promise<WriteResult> {
    return this.write({ kind: "merge-plan", taskId, runId, text });
  }

  appendNotes(taskId: string, text: string): Promise<WriteResult> {
    return this.write({ kind: "append-notes", taskId, text });
  }

  setFinalSummary(taskId: string, text: string): Promise<WriteResult> {
    return this.write({ kind: "set-final-summary", taskId, text });
  }

  /** Checks the given acceptance criteria and Definition of Done items (1-based numbers); does nothing when both lists are empty. */
  async checkItems(taskId: string, items: { ac: readonly number[]; dod: readonly number[] }): Promise<WriteResult> {
    if (items.ac.length === 0 && items.dod.length === 0) return { status: "applied" };
    return this.write({ kind: "check-items", taskId, ac: items.ac, dod: items.dod });
  }

  /**
   * Removes, rewords (in place) and adds acceptance criteria in one edit and commits the task file on the base branch, so the
   * change is part of the task's definition on the main checkout. The task is read when the write is applied, so it is safe to
   * apply twice; does nothing when all three lists are empty.
   */
  async editCriteria(
    taskId: string,
    changes: {
      remove: readonly { number: number; text: string }[];
      amend: readonly { number: number; text: string; newText: string }[];
      add: readonly string[];
    },
  ): Promise<WriteResult> {
    if (changes.remove.length === 0 && changes.amend.length === 0 && changes.add.length === 0) return { status: "applied" };
    return this.write({ kind: "edit-criteria", taskId, remove: changes.remove, amend: changes.amend, add: changes.add });
  }

  /**
   * Removes and adds Definition of Done items of the task and commits the task file on the base branch. The task is read when
   * the write is applied, so it is safe to apply twice; does nothing when both lists are empty. The project's Backlog config
   * is never read or written: Backlog copies its defaults into a task when it creates it, and they are edited there.
   */
  async editDefinitionOfDone(
    taskId: string,
    changes: { remove: readonly { number: number; text: string }[]; add: readonly string[] },
  ): Promise<WriteResult> {
    if (changes.remove.length === 0 && changes.add.length === 0) return { status: "applied" };
    return this.write({ kind: "edit-dod", taskId, remove: changes.remove, add: changes.add });
  }

  /** Adds and removes the named labels, leaving the task's other labels alone; does nothing when both lists are empty. */
  async setLabels(taskId: string, labels: { add: readonly string[]; remove: readonly string[] }): Promise<WriteResult> {
    if (labels.add.length === 0 && labels.remove.length === 0) return { status: "applied" };
    return this.write({ kind: "set-labels", taskId, add: labels.add, remove: labels.remove });
  }

  /**
   * Creates a task in the default status, unassigned, and returns its id. It cannot be held for later
   * because the caller needs the id, so it throws BacklogCheckoutError when the main checkout is off base.
   */
  createTask(input: NewTaskInput): Promise<{ id: string }> {
    return this.withCheckout(async () => {
      const branch = await this.currentBranch();
      if (branch !== this.baseBranch) {
        throw new BacklogCheckoutError(`cannot create a task: ${this.projectPath} is on ${branch}, not ${this.baseBranch}`);
      }
      const args = createArgs(input);
      const result = await this.runWithLockRetry(() => args);
      const match = CREATED_TASK_LINE.exec(result.stdout);
      if (!match?.[1]) {
        throw new BacklogParseError(args, `could not read the new task id from: ${result.stdout.slice(0, 200)}`);
      }
      return { id: match[1] };
    });
  }

  /**
   * Runs the write, or holds it when the main checkout is off its base branch. Held
   * writes that are still queued run first once the checkout is back on base, so
   * writes always apply in the order they were requested.
   */
  write(op: WriteOp): Promise<WriteResult> {
    return this.withCheckout(async (): Promise<WriteResult> => {
      const branch = await this.currentBranch();
      if (branch !== this.baseBranch) {
        const held = await this.queue.enqueue(op);
        return { status: "held", held, branch };
      }
      const backlog = await this.queue.list();
      if (backlog.length > 0) {
        const flush = await flushWriteQueue(this.queue, (queued) => this.applyHeld(queued));
        if (flush.error !== undefined) {
          const held = await this.queue.enqueue(op);
          return { status: "held", held, branch };
        }
      }
      await this.applyWrite(op);
      return { status: "applied" };
    });
  }

  /** Replays held writes in order if the checkout is on base; otherwise does nothing. */
  flushHeld(): Promise<FlushResult> {
    return this.withCheckout(async () => {
      const branch = await this.currentBranch();
      if (branch !== this.baseBranch) {
        return { flushed: 0, remaining: (await this.queue.list()).length };
      }
      return flushWriteQueue(this.queue, (op) => this.applyHeld(op));
    });
  }

  /** The branch the main checkout currently has checked out. */
  async currentBranch(): Promise<string> {
    const result = await this.exec("git", ["-C", this.projectPath, "branch", "--show-current"]);
    const branch = result.stdout.trim();
    if (result.exitCode !== 0) {
      throw new BacklogCheckoutError(`cannot read branch of ${this.projectPath}: ${result.stderr.trim()}`);
    }
    if (branch === "") {
      throw new BacklogCheckoutError(`${this.projectPath} has a detached HEAD`);
    }
    return branch;
  }

  // ---- internals ----

  private keyPromise: Promise<string> | undefined;

  /** Runs `fn` under the shared mutex, keyed by the realpath of the main checkout. */
  private async withCheckout<T>(fn: () => Promise<T>): Promise<T> {
    this.keyPromise ??= realpath(this.projectPath);
    const key = await this.keyPromise;
    return this.mutex.run(key, fn);
  }

  /** Reads one task; the caller holds the checkout mutex. */
  private async readTask(taskId: string, timeoutMs?: number): Promise<TaskDetail> {
    const args = ["task", "view", taskId, "--json"];
    const stdout = (await this.runChecked(args, timeoutMs)).stdout;
    return parseEnvelope(args, stdout, taskViewEnvelopeSchema).task;
  }

  /**
   * Replays one held write. A merge-plan, edit-criteria or edit-dod write whose task cannot be read (missing, archived, or a
   * view that fails validation) is logged and dropped so it cannot block the writes behind it.
   */
  private async applyHeld(op: WriteOp): Promise<void> {
    try {
      await this.applyWrite(op);
    } catch (error) {
      if (!(error instanceof PlanTaskUnreadableError)) throw error;
      this.onDroppedWrite?.({ op, reason: error.message });
    }
  }

  /** Reads the task a read-modify-write op works on; a task that cannot be read (missing, archived, invalid view) throws PlanTaskUnreadableError. */
  private async readTaskForWrite(taskId: string): Promise<TaskDetail> {
    try {
      return await this.readTask(taskId);
    } catch (error) {
      if (error instanceof BacklogCommandError || error instanceof BacklogParseError) throw new PlanTaskUnreadableError(error.message);
      throw error;
    }
  }

  /**
   * Applies one write; the caller holds the checkout mutex. A merge-plan op reads the task's
   * current plan, merges and writes inside every attempt, so a retry after a lock collision does
   * not overwrite an edit made in between.
   */
  private async applyWrite(op: WriteOp): Promise<void> {
    if (op.kind === "merge-plan") {
      await this.runWithLockRetry(async () => {
        const current = await this.readTaskForWrite(op.taskId);
        const text = mergeRunPlan(current.implementationPlan, op.runId, op.text);
        return editArgs({ kind: "set-plan", taskId: op.taskId, text });
      });
      return;
    }
    if (op.kind === "queue-subtask") {
      await this.runWithLockRetry(async () => {
        const current = await this.readTaskForWrite(op.taskId);
        if (current.assignees.some((a) => a !== op.assignee) || op.leaveAloneStatuses.includes(current.status)) return [];
        return editArgs({ kind: "set-assignees", taskId: op.taskId, assignees: [op.assignee] }).concat(["--status", op.readyStatus]);
      });
      return;
    }
    if (op.kind === "edit-criteria") {
      let taskPath: string | null | undefined;
      await this.runWithLockRetry(async () => {
        const current = await this.readTaskForWrite(op.taskId);
        taskPath = current.path;
        return criteriaEditArgs(op, numberItems("ac", current.acceptanceCriteria));
      });
      if (taskPath) await this.commitTaskFile(op.taskId, taskPath, CRITERIA_COMMIT_SUBJECT);
      return;
    }
    if (op.kind === "edit-dod") {
      let taskPath: string | null | undefined;
      await this.runWithLockRetry(async () => {
        const current = await this.readTaskForWrite(op.taskId);
        taskPath = current.path;
        return dodEditArgs(op, numberItems("dod", current.definitionOfDone));
      });
      if (taskPath) await this.commitTaskFile(op.taskId, taskPath, DOD_COMMIT_SUBJECT);
      return;
    }
    const args = editArgs(op);
    await this.runWithLockRetry(() => args);
  }

  /**
   * Commits the task file (and nothing else) on the main checkout's current branch when it differs from HEAD or is untracked.
   * It runs even when the edit had nothing left to change, so a replay after a crash between the edit and the commit finishes the commit.
   */
  private async commitTaskFile(taskId: string, taskPath: string, subject: string): Promise<void> {
    const git = async (args: string[]): Promise<ExecResult> => this.exec("git", ["-C", this.projectPath, ...args]);
    const fail = (what: string, result: ExecResult): never => {
      throw new BacklogCheckoutError(`cannot ${what} ${taskPath} in ${this.projectPath}: ${result.stderr.trim() || result.stdout.trim()}`);
    };
    const added = await git(["add", "--", taskPath]);
    if (added.exitCode !== 0) fail("stage", added);
    const diff = await git(["diff", "--cached", "--quiet", "--", taskPath]);
    if (diff.exitCode === 0) return;
    const committed = await git(["commit", "-m", `${subject} ${taskId}`, "--", taskPath]);
    if (committed.exitCode !== 0) fail("commit", committed);
  }

  /** Runs the command that `buildArgs` returns, building it again for every attempt; an empty argument list means there is nothing to run. */
  private async runWithLockRetry(buildArgs: () => readonly string[] | Promise<readonly string[]>): Promise<ExecResult> {
    let delayMs = this.retry.initialDelayMs;
    for (let attempt = 1; ; attempt++) {
      const args = await buildArgs();
      if (args.length === 0) return NO_COMMAND_RESULT;
      const result = await this.run(args);
      if (result.exitCode === 0) return result;
      const init = { args, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
      if (!isLockCollision(result)) throw new BacklogCommandError(init);
      if (attempt >= this.retry.maxAttempts) throw new BacklogLockError({ ...init, attempts: attempt });
      const jittered = Math.round(delayMs * (1 - this.retry.jitter * this.random()));
      this.onLockRetry?.({ args, attempt, delayMs: jittered, stderr: result.stderr });
      await this.sleep(jittered);
      delayMs = Math.min(delayMs * this.retry.factor, this.retry.maxDelayMs);
    }
  }

  private async runChecked(args: readonly string[], timeoutMs?: number): Promise<ExecResult> {
    const result = await this.run(args, timeoutMs);
    if (result.exitCode !== 0) {
      throw new BacklogCommandError({ args, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr });
    }
    return result;
  }

  private run(args: readonly string[], timeoutMs?: number): Promise<ExecResult> {
    return this.exec(this.executable, args, {
      cwd: this.projectPath,
      env: backlogEnv(this.projectPath),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    });
  }
}

/** A merge-plan, edit-criteria or edit-dod write found that its task could not be read. */
class PlanTaskUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanTaskUnreadableError";
  }
}

export function createBacklogAdapter(options: BacklogAdapterOptions): BacklogAdapter {
  return new BacklogAdapter(options);
}

function isLockCollision(result: ExecResult): boolean {
  return result.exitCode !== 0 && `${result.stderr}\n${result.stdout}`.includes(LOCK_COLLISION_MESSAGE);
}

function listFilterArgs(filter: TaskListFilter): string[] {
  const args: string[] = [];
  if (filter.status?.length) args.push("--status", filter.status.join(","));
  if (filter.excludeStatus?.length) args.push("--exclude-status", filter.excludeStatus.join(","));
  if (filter.assignee !== undefined) args.push("--assignee", filter.assignee);
  if (filter.unassigned) args.push("--unassigned");
  if (filter.labels?.length) args.push("--labels", filter.labels.join(","));
  if (filter.parent !== undefined) args.push("--parent", filter.parent);
  if (filter.ready) args.push("--ready");
  if (filter.search !== undefined) args.push("--search", filter.search);
  return args;
}

/** Arguments of `backlog task create`; `-a ""` keeps the project's default assignee off the new task. */
function createArgs(input: NewTaskInput): string[] {
  const args = ["task", "create", input.title, "-d", input.description, "-a", "", "--plain"];
  if (input.labels && input.labels.length > 0) args.push("-l", input.labels.join(","));
  if (input.dependsOn && input.dependsOn.length > 0) args.push("--dep", input.dependsOn.join(","));
  return args;
}

/**
 * The `backlog task edit` arguments for an edit-criteria write against the task's current criteria, or an empty list when
 * nothing is left to do. A removal or amendment stays only when the criterion with that number still has that text; an
 * addition stays only when no remaining criterion has that text. A criterion is matched by number and text, so when two
 * criteria have the same text a replay of a removal can match the second one after the first is gone. The result replaces the whole list, in the original
 * order with amended items in place and additions last; Backlog keeps the checks of items whose text is unchanged.
 */
export function criteriaEditArgs(op: Extract<WriteOp, { kind: "edit-criteria" }>, current: readonly NumberedItem[]): string[] {
  const matches = (r: { number: number; text: string }): boolean => current.some((c) => c.number === r.number && c.text.trim() === r.text.trim());
  const removed = new Set(op.remove.filter(matches).map((r) => r.number));
  const amended = new Map(op.amend.filter((a) => matches(a) && !removed.has(a.number) && a.newText.trim().length > 0).map((a) => [a.number, a.newText.trim()]));
  const final = current.filter((c) => !removed.has(c.number)).map((c) => amended.get(c.number) ?? c.text.trim());
  const present = new Set(final);
  for (const text of op.add.map((a) => a.trim())) {
    if (text.length === 0 || present.has(text)) continue;
    present.add(text);
    final.push(text);
  }
  if (final.length === current.length && final.every((text, i) => text === current[i]!.text.trim())) return [];
  const head = ["task", "edit", op.taskId];
  return final.length === 0 ? [...head, "--clear-ac"] : [...head, ...final.flatMap((text) => ["--acceptance-criteria", text])];
}

/**
 * The `backlog task edit` arguments for an edit-dod write against the task's current Definition of Done items, or an empty
 * list when nothing is left to do. A removal stays only when the item with that number still has that text; an addition stays
 * only when no remaining item has that text. A removal whose text is also being added is skipped, since removing and re-adding the same text would clear its check and repeat on every replay. Removal numbers are the
 * numbers before the edit, which is how `--remove-dod` reads them, and Backlog keeps the checks of the other items.
 */
export function dodEditArgs(op: Extract<WriteOp, { kind: "edit-dod" }>, current: readonly NumberedItem[]): string[] {
  const wanted = new Set(op.add.map((a) => a.trim()));
  const removed = new Set(
    op.remove.filter((r) => !wanted.has(r.text.trim()) && current.some((c) => c.number === r.number && c.text.trim() === r.text.trim())).map((r) => r.number),
  );
  const present = new Set(current.filter((c) => !removed.has(c.number)).map((c) => c.text.trim()));
  const added: string[] = [];
  for (const text of op.add.map((a) => a.trim())) {
    if (text.length === 0 || present.has(text)) continue;
    present.add(text);
    added.push(text);
  }
  if (removed.size === 0 && added.length === 0) return [];
  return [
    "task",
    "edit",
    op.taskId,
    ...[...removed].sort((a, b) => a - b).flatMap((n) => ["--remove-dod", String(n)]),
    ...added.flatMap((text) => ["--dod", text]),
  ];
}

function editArgs(op: Exclude<WriteOp, { kind: "merge-plan" | "edit-criteria" | "edit-dod" | "queue-subtask" }>): string[] {
  const head = ["task", "edit", op.taskId];
  switch (op.kind) {
    case "set-status":
      return [...head, "--status", op.status];
    case "set-assignees":
      return [...head, "--assignee", op.assignees.join(",")];
    case "add-comment":
      return [...head, "--comment", op.text, "--comment-author", op.author];
    case "set-plan":
      return [...head, "--plan", op.text];
    case "append-notes":
      return [...head, "--append-notes", op.text];
    case "set-final-summary":
      return [...head, "--final-summary", op.text];
    case "check-items":
      return [
        ...head,
        ...op.ac.flatMap((n) => ["--check-ac", String(n)]),
        ...op.dod.flatMap((n) => ["--check-dod", String(n)]),
      ];
    case "set-labels":
      return [
        ...head,
        ...op.add.flatMap((label) => ["--add-label", label]),
        ...op.remove.flatMap((label) => ["--remove-label", label]),
      ];
  }
}

function parseEnvelope<T>(args: readonly string[], stdout: string, schema: z.ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    throw new BacklogParseError(args, "output is not valid JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new BacklogParseError(args, parsed.error.message);
  return parsed.data;
}
