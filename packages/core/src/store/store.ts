import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { openDatabase, transaction } from "./db.js";

/** Epoch milliseconds, used for every timestamp in the store. */
export type EpochMs = number;

export type FindingSeverity = "blocking" | "minor" | "nit";
export type FindingStatus = "open" | "fixed";
export type DecisionKind = "approve" | "approve-plan" | "send_back" | "abort";

/** Run states after which a run is no longer open. */
export const TERMINAL_RUN_STATES: readonly string[] = ["done", "aborted"];

export interface Project {
  id: number;
  mainPath: string;
  slug: string;
  enabled: boolean;
  lastError: string | null;
}

export interface TaskSnapshot {
  projectId: number;
  taskId: string;
  status: string;
  assignees: string[];
  title: string;
  updatedAt: EpochMs;
  raw: unknown;
}

export interface Run {
  id: number;
  projectId: number;
  taskId: string;
  runNumber: number;
  state: string;
  branch: string | null;
  worktreePath: string | null;
  baseSha: string | null;
  /** The branch the run starts from and merges into; null until the worktree step stores it (a run past that step with none targets base). */
  targetBranch: string | null;
  /** The feature branch a feature merge run (a parent's own run) started from; null for every other run. */
  featureBranch: string | null;
  factoryVersion: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
  outcome: string | null;
  /** The round the run is in; steps created now carry it. Starts at 1. */
  round: number;
  /** USD added to the run budget by resumes, on top of the configured per-run budget. */
  budgetExtraUsd: number;
}

export interface NewRun {
  projectId: number;
  taskId: string;
  state: string;
  factoryVersion: string;
  branch?: string;
  worktreePath?: string;
  baseSha?: string;
}

export type RunPatch = Partial<Pick<Run, "state" | "branch" | "worktreePath" | "baseSha" | "targetBranch" | "featureBranch" | "outcome" | "round" | "budgetExtraUsd">>;

export interface Step {
  id: number;
  runId: number;
  ordinal: number;
  /** The run's round when the step was created; 1 for every step of a run that never repeats. */
  round: number;
  role: string;
  state: string;
  startedAt: EpochMs | null;
  endedAt: EpochMs | null;
  model: string | null;
  sessionId: string | null;
  childPid: number | null;
  settingSources: string[] | null;
  turns: number | null;
  durationMs: number | null;
  durationApiMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreateTokens: number | null;
  costUsd: number | null;
  exitSubtype: string | null;
  error: string | null;
  /** The session's apiKeySource from its system init message; null before init or for steps that start no session. */
  authSource: string | null;
  /** The resume (limits and who gave them) this step was started by; null for a step no resume started. */
  resumeId: number | null;
}

/** A blocked run resumed from its blocked step, with the limits the resumer gave for it. */
export interface Resume {
  id: number;
  runId: number;
  /** The role of the step that blocked and was resumed. */
  role: string;
  round: number;
  actor: string;
  /** Turn limit for the resumed step only; null keeps the configured limit. */
  turns: number | null;
  /** Wall-clock limit in minutes for the resumed step only; null keeps the configured limit. */
  minutes: number | null;
  /** USD added to the run budget; null adds nothing. */
  budgetUsd: number | null;
  /** The id of the run's newest step when it was resumed: attempts are counted from steps after it. */
  lastStepId: number;
  at: EpochMs;
}

export type NewResume = Omit<Resume, "id" | "at"> & { at?: EpochMs };

export interface NewStep {
  runId: number;
  role: string;
  state: string;
  startedAt?: EpochMs;
  model?: string;
  settingSources?: string[];
}

export type StepPatch = Partial<Omit<Step, "id" | "runId" | "ordinal" | "round">>;

/** Metrics and identity of a finished (or interrupted) agent session. */
export type SessionMetrics = Partial<
  Pick<
    Step,
    | "sessionId"
    | "model"
    | "childPid"
    | "turns"
    | "durationMs"
    | "durationApiMs"
    | "inputTokens"
    | "outputTokens"
    | "cacheReadTokens"
    | "cacheCreateTokens"
    | "costUsd"
    | "exitSubtype"
    | "authSource"
  >
>;

/** A question an agent asked the operator during a step; reply is null until answered. */
export interface Question {
  id: number;
  runId: number;
  stepId: number;
  question: string;
  askedAt: EpochMs;
  reply: string | null;
  repliedAt: EpochMs | null;
}

export interface Finding {
  id: number;
  runId: number;
  stepId: number;
  severity: FindingSeverity;
  file: string | null;
  line: number | null;
  summary: string;
  scenario: string | null;
  status: FindingStatus;
}

export interface NewFinding {
  runId: number;
  stepId: number;
  severity: FindingSeverity;
  summary: string;
  file?: string;
  line?: number;
  scenario?: string;
}

/** Kinds of evidence result: an acceptance criterion, a definition of done item, or a named check. */
export type EvidenceKind = "ac" | "dod" | "check";
export type EvidenceOutcome = "pass" | "fail";

/** One stored result of a run's evidence: per criterion, DoD item or check. */
export interface EvidenceResult {
  id: number;
  runId: number;
  kind: EvidenceKind;
  /** 1-based position for ac and dod; null for a check. */
  number: number | null;
  /** Name of a check; null for ac and dod. */
  name: string | null;
  /** The criterion text at evidence time, or the check name. */
  text: string;
  result: EvidenceOutcome;
  /** Paths relative to the run's evidence folder. */
  artifacts: string[];
  note: string;
  ordinal: number;
}

export type NewEvidenceResult = Omit<EvidenceResult, "id" | "runId" | "ordinal">;

/** The five kinds of statement (run-statements.md, Kinds). */
export type StatementKind = "should" | "verdict" | "problem" | "choice" | "note";
/** Who has to act on a statement; null when nobody has to. */
export type StatementNext = "fix" | "verify" | "operator" | "later";
export type StatementSeverity = "red" | "yellow" | "green";

/** A cited stretch of the run's diff. */
export interface StatementHunk {
  path: string;
  startLine: number;
  endLine: number;
}

/** What a statement is about: another statement of the run, a step, a stretch of the diff or a file. */
export type StatementAbout =
  | { type: "statement"; ref: string }
  | { type: "step"; stepId: number }
  | { type: "hunk"; path: string; startLine: number; endLine: number }
  | { type: "file"; path: string };

/** One citation: how the claim was checked, the evidence files and diff hunks that show it, and a quoted excerpt. */
export interface StatementProof {
  method: string;
  artifacts: string[];
  hunks: StatementHunk[];
  excerpt: string;
}

/** One stored statement. Rows are never edited. */
export interface Statement {
  id: number;
  runId: number;
  /** Short id, unique in the run: `s1`, `s2`, ... */
  ref: string;
  kind: StatementKind;
  title: string;
  body: string;
  about: StatementAbout[];
  /** Refs of the statements this one answers. */
  replyTo: string[];
  /** Refs of the statements of the same kind this one stands in for. */
  replaces: string[];
  next: StatementNext | null;
  status: string | null;
  severity: StatementSeverity | null;
  proof: StatementProof[];
  /** A few machine-read values, where factory's code needs them. */
  data: unknown;
  /** `verify:<model>`, `review:<model>`, `factory` or `operator`. */
  author: string;
  /** The step that produced it; null for a should factory wrote from the task. */
  stepId: number | null;
  /** Position within the step's batch. */
  ordinal: number;
  round: number;
  at: EpochMs;
}

/** A statement to add; factory gives the id, ref, ordinal, round and time. */
export interface NewStatement {
  kind: StatementKind;
  title: string;
  body?: string;
  about?: StatementAbout[];
  replyTo?: string[];
  replaces?: string[];
  next?: StatementNext | null;
  status?: string | null;
  severity?: StatementSeverity | null;
  proof?: StatementProof[];
  data?: unknown;
  author: string;
}

export interface Decision {
  id: number;
  runId: number;
  kind: DecisionKind;
  comment: string | null;
  at: EpochMs;
}

export interface StoredEvent {
  id: number;
  projectId: number;
  taskId: string | null;
  kind: string;
  payload: unknown;
  at: EpochMs;
  processed: boolean;
}

export interface NewEvent {
  projectId: number;
  kind: string;
  taskId?: string;
  payload?: unknown;
}

export interface ProjectWarning {
  projectId: number;
  kind: string;
  message: string;
  updatedAt: EpochMs;
}

/** Why a task that looks eligible has not been started (or needs attention). */
export interface TaskHold {
  projectId: number;
  taskId: string;
  kind: string;
  message: string;
  details: unknown;
  updatedAt: EpochMs;
}

/** What a committed write touched; delivered to Store.onChange listeners. */
export interface StoreChange {
  kind: "run" | "step" | "event" | "project";
  id: number;
  runId?: number;
  projectId?: number;
  taskId?: string;
}

export type StoreChangeListener = (change: StoreChange) => void;

export interface HeldWrite {
  id: number;
  projectId: number;
  ordinal: number;
  payload: unknown;
  createdAt: EpochMs;
  flushedAt: EpochMs | null;
}

type Row = Record<string, unknown>;

const STEP_COLUMNS: Record<keyof StepPatch, string> = {
  role: "role",
  state: "state",
  startedAt: "started_at",
  endedAt: "ended_at",
  model: "model",
  sessionId: "session_id",
  childPid: "child_pid",
  settingSources: "setting_sources",
  turns: "turns",
  durationMs: "duration_ms",
  durationApiMs: "duration_api_ms",
  inputTokens: "input_tokens",
  outputTokens: "output_tokens",
  cacheReadTokens: "cache_read_tokens",
  cacheCreateTokens: "cache_create_tokens",
  costUsd: "cost_usd",
  exitSubtype: "exit_subtype",
  error: "error",
  authSource: "auth_source",
  resumeId: "resume_id",
};

const RUN_COLUMNS: Record<keyof RunPatch, string> = {
  state: "state",
  branch: "branch",
  worktreePath: "worktree_path",
  baseSha: "base_sha",
  targetBranch: "target_branch",
  featureBranch: "feature_branch",
  outcome: "outcome",
  round: "round",
  budgetExtraUsd: "budget_extra_usd",
};

/** Prefix of a statement's short id. */
const STATEMENT_REF_PREFIX = "s";
const json = (v: unknown): string => JSON.stringify(v ?? null);

function toProject(r: Row): Project {
  return {
    id: r.id as number,
    mainPath: r.main_path as string,
    slug: r.slug as string,
    enabled: r.enabled === 1,
    lastError: r.last_error as string | null,
  };
}

function toSnapshot(r: Row): TaskSnapshot {
  return {
    projectId: r.project_id as number,
    taskId: r.task_id as string,
    status: r.status as string,
    assignees: JSON.parse(r.assignees as string) as string[],
    title: r.title as string,
    updatedAt: r.updated_at as number,
    raw: JSON.parse(r.raw as string),
  };
}

function toRun(r: Row): Run {
  return {
    id: r.id as number,
    projectId: r.project_id as number,
    taskId: r.task_id as string,
    runNumber: r.run_number as number,
    state: r.state as string,
    branch: r.branch as string | null,
    worktreePath: r.worktree_path as string | null,
    baseSha: r.base_sha as string | null,
    targetBranch: r.target_branch as string | null,
    featureBranch: r.feature_branch as string | null,
    factoryVersion: r.factory_version as string,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
    outcome: r.outcome as string | null,
    round: r.round as number,
    budgetExtraUsd: r.budget_extra_usd as number,
  };
}

function toResume(r: Row): Resume {
  return {
    id: r.id as number,
    runId: r.run_id as number,
    role: r.role as string,
    round: r.round as number,
    actor: r.actor as string,
    turns: r.turns as number | null,
    minutes: r.minutes as number | null,
    budgetUsd: r.budget_usd as number | null,
    lastStepId: r.last_step_id as number,
    at: r.at as number,
  };
}

// SDK results can include all prior calls in a resumed session. Keep raw
// snapshots on disk and attribute only increases above the prior maximum.
// Missing session IDs never match in SQL. A zeroed result cannot refund spend.
const STEP_COST = `MAX(0, steps.cost_usd - COALESCE((
  SELECT MAX(prior.cost_usd) FROM steps AS prior
  WHERE prior.run_id = steps.run_id AND prior.session_id = steps.session_id
    AND prior.ordinal < steps.ordinal
), 0))`;
const STEP_SELECT = `SELECT *, ${STEP_COST} AS step_cost_usd FROM steps`;

function toStep(r: Row): Step {
  const sources = r.setting_sources as string | null;
  return {
    id: r.id as number,
    runId: r.run_id as number,
    ordinal: r.ordinal as number,
    round: r.round as number,
    role: r.role as string,
    state: r.state as string,
    startedAt: r.started_at as number | null,
    endedAt: r.ended_at as number | null,
    model: r.model as string | null,
    sessionId: r.session_id as string | null,
    childPid: r.child_pid as number | null,
    settingSources: sources === null ? null : (JSON.parse(sources) as string[]),
    turns: r.turns as number | null,
    durationMs: r.duration_ms as number | null,
    durationApiMs: r.duration_api_ms as number | null,
    inputTokens: r.input_tokens as number | null,
    outputTokens: r.output_tokens as number | null,
    cacheReadTokens: r.cache_read_tokens as number | null,
    cacheCreateTokens: r.cache_create_tokens as number | null,
    costUsd: r.step_cost_usd as number | null,
    exitSubtype: r.exit_subtype as string | null,
    error: r.error as string | null,
    authSource: r.auth_source as string | null,
    resumeId: r.resume_id as number | null,
  };
}

function toEvidenceResult(r: Row): EvidenceResult {
  return {
    id: r.id as number,
    runId: r.run_id as number,
    kind: r.kind as EvidenceKind,
    number: r.number as number | null,
    name: r.name as string | null,
    text: r.text as string,
    result: r.result as EvidenceOutcome,
    artifacts: JSON.parse(r.artifacts as string) as string[],
    note: r.note as string,
    ordinal: r.ordinal as number,
  };
}

function toStatement(r: Row): Statement {
  return {
    id: r.id as number,
    runId: r.run_id as number,
    ref: r.ref as string,
    kind: r.kind as StatementKind,
    title: r.title as string,
    body: r.body as string,
    about: JSON.parse(r.about as string) as StatementAbout[],
    replyTo: JSON.parse(r.reply_to as string) as string[],
    replaces: JSON.parse(r.replaces as string) as string[],
    next: r.next as StatementNext | null,
    status: r.status as string | null,
    severity: r.severity as StatementSeverity | null,
    proof: JSON.parse(r.proof as string) as StatementProof[],
    data: r.data === null ? null : JSON.parse(r.data as string),
    author: r.author as string,
    stepId: r.step_id as number | null,
    ordinal: r.ordinal as number,
    round: r.round as number,
    at: r.at as EpochMs,
  };
}

function toQuestion(r: Row): Question {
  return {
    id: r.id as number,
    runId: r.run_id as number,
    stepId: r.step_id as number,
    question: r.question as string,
    askedAt: r.asked_at as number,
    reply: r.reply as string | null,
    repliedAt: r.replied_at as number | null,
  };
}

function toFinding(r: Row): Finding {
  return {
    id: r.id as number,
    runId: r.run_id as number,
    stepId: r.step_id as number,
    severity: r.severity as FindingSeverity,
    file: r.file as string | null,
    line: r.line as number | null,
    summary: r.summary as string,
    scenario: r.scenario as string | null,
    status: r.status as FindingStatus,
  };
}

function toDecision(r: Row): Decision {
  return {
    id: r.id as number,
    runId: r.run_id as number,
    kind: r.kind as DecisionKind,
    comment: r.comment as string | null,
    at: r.at as number,
  };
}

function toEvent(r: Row): StoredEvent {
  return {
    id: r.id as number,
    projectId: r.project_id as number,
    taskId: r.task_id as string | null,
    kind: r.kind as string,
    payload: JSON.parse(r.payload as string),
    at: r.at as number,
    processed: r.processed === 1,
  };
}

function toHeldWrite(r: Row): HeldWrite {
  return {
    id: r.id as number,
    projectId: r.project_id as number,
    ordinal: r.ordinal as number,
    payload: JSON.parse(r.payload as string),
    createdAt: r.created_at as number,
    flushedAt: r.flushed_at as number | null,
  };
}

/** Typed access to the factory database. All SQL lives in this module. */
export class Store {
  constructor(
    readonly db: DatabaseSync,
    private readonly now: () => EpochMs = Date.now,
  ) {}

  private readonly listeners = new Set<StoreChangeListener>();
  /** Changes written inside the open transaction, delivered after its commit. */
  private pendingChanges: StoreChange[] = [];

  static open(path: string, now?: () => EpochMs): Store {
    return new Store(openDatabase(path), now);
  }

  close(): void {
    this.db.close();
  }

  /** Runs fn in a transaction; a call made inside an open transaction joins it. */
  transaction<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn();
    let result: T;
    try {
      result = transaction(this.db, fn);
    } catch (err) {
      this.pendingChanges = [];
      throw err;
    }
    this.flushChanges();
    return result;
  }

  /**
   * Calls listener after each committed write to runs, steps or events. Writes inside
   * transaction() are delivered after the outermost commit and dropped on rollback.
   * A throwing listener is ignored. Returns a function that removes the listener.
   */
  onChange(listener: StoreChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(change: StoreChange): void {
    if (this.listeners.size === 0) return;
    this.pendingChanges.push(change);
    if (!this.db.isTransaction) this.flushChanges();
  }

  private flushChanges(): void {
    const changes = this.pendingChanges;
    this.pendingChanges = [];
    for (const change of changes) {
      for (const listener of [...this.listeners]) {
        try {
          listener(change);
        } catch {
          // A listener failure must not affect the write that already committed.
        }
      }
    }
  }

  private runChange(run: Pick<Run, "id" | "projectId" | "taskId">): StoreChange {
    return { kind: "run", id: run.id, runId: run.id, projectId: run.projectId, taskId: run.taskId };
  }

  private emitStepChange(stepId: number): void {
    if (this.listeners.size === 0) return;
    const r = this.get(
      "SELECT s.run_id, r.project_id, r.task_id FROM steps s JOIN runs r ON r.id = s.run_id WHERE s.id = ?",
      stepId,
    );
    if (!r) return;
    this.emitChange({
      kind: "step",
      id: stepId,
      runId: r.run_id as number,
      projectId: r.project_id as number,
      taskId: r.task_id as string,
    });
  }

  private all(sql: string, ...params: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...params) as Row[];
  }

  private get(sql: string, ...params: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined;
  }

  private run(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...params).lastInsertRowid);
  }

  private update(
    table: string,
    id: number,
    columns: Record<string, string>,
    patch: Record<string, unknown>,
    extra: Record<string, SQLInputValue> = {},
  ): boolean {
    const sets: string[] = [];
    const values: SQLInputValue[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      const column = columns[key];
      if (!column) throw new Error(`unknown ${table} field: ${key}`);
      sets.push(`${column} = ?`);
      values.push(Array.isArray(value) ? json(value) : (value as SQLInputValue));
    }
    for (const [column, value] of Object.entries(extra)) {
      sets.push(`${column} = ?`);
      values.push(value);
    }
    if (sets.length === 0) return false;
    this.run(`UPDATE ${table} SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    return true;
  }

  // Projects

  /** Inserts a project, or returns the existing one with the same main checkout path. */
  upsertProject(input: { mainPath: string; slug: string; enabled?: boolean }): Project {
    const before = this.getProjectByPath(input.mainPath);
    this.run(
      `INSERT INTO projects (main_path, slug, enabled) VALUES (?, ?, ?)
       ON CONFLICT(main_path) DO UPDATE SET slug = excluded.slug, enabled = excluded.enabled`,
      input.mainPath,
      input.slug,
      input.enabled === false ? 0 : 1,
    );
    const project = this.getProjectByPath(input.mainPath)!;
    if (!before || before.enabled !== project.enabled || before.slug !== project.slug) this.emitProjectChange(project.id);
    return project;
  }

  private emitProjectChange(projectId: number): void {
    this.emitChange({ kind: "project", id: projectId, projectId });
  }

  getProject(id: number): Project | undefined {
    const r = this.get("SELECT * FROM projects WHERE id = ?", id);
    return r && toProject(r);
  }

  getProjectByPath(mainPath: string): Project | undefined {
    const r = this.get("SELECT * FROM projects WHERE main_path = ?", mainPath);
    return r && toProject(r);
  }

  listProjects(): Project[] {
    return this.all("SELECT * FROM projects ORDER BY slug").map(toProject);
  }

  setProjectEnabled(id: number, enabled: boolean): void {
    if (this.getProject(id)?.enabled === enabled) return;
    this.run("UPDATE projects SET enabled = ? WHERE id = ?", enabled ? 1 : 0, id);
    this.emitProjectChange(id);
  }

  /** Records the project's last error; emits a project change only when the value changed. */
  setProjectError(id: number, lastError: string | null): void {
    if (this.getProject(id)?.lastError === lastError) return;
    this.run("UPDATE projects SET last_error = ? WHERE id = ?", lastError, id);
    this.emitProjectChange(id);
  }

  // Task snapshots

  upsertTaskSnapshot(input: Omit<TaskSnapshot, "updatedAt"> & { updatedAt?: EpochMs }): void {
    this.run(
      `INSERT INTO task_snapshots (project_id, task_id, status, assignees, title, updated_at, raw)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, task_id) DO UPDATE SET status = excluded.status,
         assignees = excluded.assignees, title = excluded.title,
         updated_at = excluded.updated_at, raw = excluded.raw`,
      input.projectId,
      input.taskId,
      input.status,
      json(input.assignees),
      input.title,
      input.updatedAt ?? this.now(),
      json(input.raw),
    );
  }

  getTaskSnapshot(projectId: number, taskId: string): TaskSnapshot | undefined {
    const r = this.get("SELECT * FROM task_snapshots WHERE project_id = ? AND task_id = ?", projectId, taskId);
    return r && toSnapshot(r);
  }

  listTaskSnapshots(projectId: number): TaskSnapshot[] {
    return this.all("SELECT * FROM task_snapshots WHERE project_id = ? ORDER BY task_id", projectId).map(toSnapshot);
  }

  deleteTaskSnapshot(projectId: number, taskId: string): void {
    this.run("DELETE FROM task_snapshots WHERE project_id = ? AND task_id = ?", projectId, taskId);
  }

  // Runs

  /** Creates the next run (run_number = previous max + 1) for a task. */
  createRun(input: NewRun): Run {
    return this.transaction(() => {
      const next = this.get(
        "SELECT COALESCE(MAX(run_number), 0) + 1 AS n FROM runs WHERE project_id = ? AND task_id = ?",
        input.projectId,
        input.taskId,
      )!.n as number;
      const now = this.now();
      const id = this.run(
        `INSERT INTO runs (project_id, task_id, run_number, state, branch, worktree_path, base_sha,
           factory_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.projectId,
        input.taskId,
        next,
        input.state,
        input.branch ?? null,
        input.worktreePath ?? null,
        input.baseSha ?? null,
        input.factoryVersion,
        now,
        now,
      );
      const run = this.getRun(id)!;
      this.emitChange(this.runChange(run));
      return run;
    });
  }

  getRun(id: number): Run | undefined {
    const r = this.get("SELECT * FROM runs WHERE id = ?", id);
    return r && toRun(r);
  }

  updateRun(id: number, patch: RunPatch): void {
    this.update("runs", id, RUN_COLUMNS, patch, { updated_at: this.now() });
    if (this.listeners.size === 0) return;
    const r = this.get("SELECT id, project_id, task_id FROM runs WHERE id = ?", id);
    if (r) this.emitChange(this.runChange({ id, projectId: r.project_id as number, taskId: r.task_id as string }));
  }

  /** Runs for a task, oldest first. */
  listRunsForTask(projectId: number, taskId: string): Run[] {
    return this.all("SELECT * FROM runs WHERE project_id = ? AND task_id = ? ORDER BY run_number", projectId, taskId).map(toRun);
  }

  /** The task's open run (state not done or aborted), if any. */
  getOpenRun(projectId: number, taskId: string): Run | undefined {
    const r = this.get(
      `SELECT * FROM runs WHERE project_id = ? AND task_id = ? AND state NOT IN ('done', 'aborted')
       ORDER BY run_number DESC LIMIT 1`,
      projectId,
      taskId,
    );
    return r && toRun(r);
  }

  /** All open runs, optionally for one project, oldest first. */
  listOpenRuns(projectId?: number): Run[] {
    const where = projectId === undefined ? "" : "AND project_id = ?";
    const params = projectId === undefined ? [] : [projectId];
    return this.all(`SELECT * FROM runs WHERE state NOT IN ('done', 'aborted') ${where} ORDER BY id`, ...params).map(toRun);
  }

  listRuns(filter: { projectId?: number; state?: string } = {}): Run[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];
    if (filter.projectId !== undefined) {
      clauses.push("project_id = ?");
      params.push(filter.projectId);
    }
    if (filter.state !== undefined) {
      clauses.push("state = ?");
      params.push(filter.state);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return this.all(`SELECT * FROM runs ${where} ORDER BY id DESC`, ...params).map(toRun);
  }

  // Steps

  /** Creates the next step (ordinal = previous max + 1) of a run, in the run's current round. */
  createStep(input: NewStep): Step {
    return this.transaction(() => {
      const next = this.get("SELECT COALESCE(MAX(ordinal), 0) + 1 AS n FROM steps WHERE run_id = ?", input.runId)!.n as number;
      const round = this.get("SELECT round FROM runs WHERE id = ?", input.runId)!.round as number;
      const id = this.run(
        `INSERT INTO steps (run_id, ordinal, round, role, state, started_at, model, setting_sources)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        input.runId,
        next,
        round,
        input.role,
        input.state,
        input.startedAt ?? null,
        input.model ?? null,
        input.settingSources ? json(input.settingSources) : null,
      );
      this.emitStepChange(id);
      return this.getStep(id)!;
    });
  }

  getStep(id: number): Step | undefined {
    const r = this.get(`${STEP_SELECT} WHERE id = ?`, id);
    return r && toStep(r);
  }

  updateStep(id: number, patch: StepPatch): void {
    if (this.update("steps", id, STEP_COLUMNS, patch)) this.emitStepChange(id);
  }

  /** Records session identity and metrics on a step. */
  recordSessionMetrics(stepId: number, metrics: SessionMetrics): void {
    this.updateStep(stepId, metrics);
  }

  /** A run's steps in order; with `round`, only that round's. */
  listSteps(runId: number, round?: number): Step[] {
    if (round === undefined) return this.all(`${STEP_SELECT} WHERE run_id = ? ORDER BY ordinal`, runId).map(toStep);
    return this.all(`${STEP_SELECT} WHERE run_id = ? AND round = ? ORDER BY ordinal`, runId, round).map(toStep);
  }

  /** Steps that were running when the process stopped, for restart recovery. */
  listStepsInState(state: string): Step[] {
    return this.all(`${STEP_SELECT} WHERE state = ? ORDER BY id`, state).map(toStep);
  }

  /** Sum of recorded step cost for a run, for budget checks. */
  getRunCostUsd(runId: number): number {
    return this.get(`SELECT COALESCE(SUM(${STEP_COST}), 0) AS c FROM steps WHERE run_id = ?`, runId)!.c as number;
  }

  /** Saves a step's structured report (any JSON value) on its row. */
  saveStepOutput(stepId: number, output: unknown): void {
    this.run("UPDATE steps SET output = ? WHERE id = ?", json(output), stepId);
    this.emitStepChange(stepId);
  }

  /** The saved report of one step, or undefined when it has none. */
  getStepOutput(stepId: number): unknown {
    const r = this.get("SELECT output FROM steps WHERE id = ? AND output IS NOT NULL", stepId);
    return r === undefined ? undefined : JSON.parse(r.output as string);
  }

  /** The newest saved report of the run's steps with this role and state (in this round when given), or undefined when none has one. */
  latestStepOutput(runId: number, role: string, state: string, round?: number): unknown {
    const r =
      round === undefined
        ? this.get(
            "SELECT output FROM steps WHERE run_id = ? AND role = ? AND state = ? AND output IS NOT NULL ORDER BY ordinal DESC LIMIT 1",
            runId,
            role,
            state,
          )
        : this.get(
            "SELECT output FROM steps WHERE run_id = ? AND role = ? AND state = ? AND round = ? AND output IS NOT NULL ORDER BY ordinal DESC LIMIT 1",
            runId,
            role,
            state,
            round,
          );
    return r === undefined ? undefined : JSON.parse(r.output as string);
  }

  // Evidence results

  /** Replaces every evidence result of a run with these, in order. */
  replaceEvidenceResults(runId: number, results: readonly NewEvidenceResult[]): void {
    this.transaction(() => {
      this.run("DELETE FROM evidence_results WHERE run_id = ?", runId);
      results.forEach((r, index) => {
        this.run(
          `INSERT INTO evidence_results (run_id, kind, number, name, text, result, artifacts, note, ordinal)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          runId,
          r.kind,
          r.number,
          r.name,
          r.text,
          r.result,
          json(r.artifacts),
          r.note,
          index + 1,
        );
      });
      this.emitRunChangeById(runId);
    });
  }

  listEvidenceResults(runId: number): EvidenceResult[] {
    return this.all("SELECT * FROM evidence_results WHERE run_id = ? ORDER BY ordinal", runId).map(toEvidenceResult);
  }

  // Statements

  /**
   * Adds statements to a run in one transaction and returns them. Each gets the next short id of the run
   * (`s1`, `s2`, ...), its position in the batch and the time. When `stepId` is set and the step already
   * has rows, nothing is written and the result is empty, so a step's rows are written once.
   */
  addStatements(runId: number, stepId: number | null, round: number, rows: readonly NewStatement[]): Statement[] {
    return this.transaction(() => {
      if (stepId !== null && this.get("SELECT 1 AS x FROM statements WHERE step_id = ? LIMIT 1", stepId)) return [];
      let next = (this.get("SELECT COALESCE(MAX(CAST(SUBSTR(ref, 2) AS INTEGER)), 0) AS n FROM statements WHERE run_id = ?", runId)!.n as number) + 1;
      const at = this.now();
      const ids = rows.map((r, index) =>
        this.run(
          `INSERT INTO statements (run_id, ref, kind, title, body, about, reply_to, replaces, next, status, severity, proof, data, author, step_id, ordinal, round, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          runId,
          `${STATEMENT_REF_PREFIX}${next++}`,
          r.kind,
          r.title,
          r.body ?? "",
          json(r.about ?? []),
          json(r.replyTo ?? []),
          json(r.replaces ?? []),
          r.next ?? null,
          r.status ?? null,
          r.severity ?? null,
          json(r.proof ?? []),
          r.data === undefined ? null : json(r.data),
          r.author,
          stepId,
          index + 1,
          round,
          at,
        ),
      );
      return ids.map((id) => toStatement(this.get("SELECT * FROM statements WHERE id = ?", id)!));
    });
  }

  /**
   * A run's statements in the order they were written. Rows with no step are always listed; a row of a
   * step is listed only when that step is done and is the latest done step of its role and round, so rows of
   * retried, interrupted, failed or superseded attempts are ignored.
   */
  listStatements(runId: number, filter: { round?: number; kind?: StatementKind } = {}): Statement[] {
    const where = ["s.run_id = ?"];
    const params: SQLInputValue[] = [runId];
    if (filter.round !== undefined) {
      where.push("s.round = ?");
      params.push(filter.round);
    }
    if (filter.kind !== undefined) {
      where.push("s.kind = ?");
      params.push(filter.kind);
    }
    return this.all(
      `SELECT s.* FROM statements s LEFT JOIN steps st ON st.id = s.step_id
       WHERE ${where.join(" AND ")} AND (s.step_id IS NULL OR (st.state = 'done' AND st.id = (
         SELECT MAX(x.id) FROM steps x WHERE x.run_id = st.run_id AND x.role = st.role AND x.round = st.round AND x.state = 'done')))
       ORDER BY s.id`,
      ...params,
    ).map(toStatement);
  }

  /** Inspector only. Keep superseded attempts visible without using them in Evidence. */
  storedStatements(runId: number): Statement[] {
    return this.all("SELECT * FROM statements WHERE run_id = ? ORDER BY id", runId).map(toStatement);
  }

  /** Whether factory has already written the run's task shoulds; the shoulds of a plan's steps do not count. */
  hasShoulds(runId: number): boolean {
    return (
      this.get(
        "SELECT 1 AS x FROM statements WHERE run_id = ? AND kind = 'should' AND step_id IS NULL AND json_extract(data, '$.planStepId') IS NULL LIMIT 1",
        runId,
      ) !== undefined
    );
  }

  /** Whether factory has already written the shoulds of the scenario steps of one plan step. */
  hasPlanStepShoulds(runId: number, planStepId: number): boolean {
    return (
      this.get(
        "SELECT 1 AS x FROM statements WHERE run_id = ? AND kind = 'should' AND step_id IS NULL AND json_extract(data, '$.planStepId') = ? LIMIT 1",
        runId,
        planStepId,
      ) !== undefined
    );
  }

  // Operator questions

  /** Stores a question an agent asked during a step; emits a run change. */
  addQuestion(input: { runId: number; stepId: number; question: string }): Question {
    const id = this.run(
      "INSERT INTO questions (run_id, step_id, question, asked_at) VALUES (?, ?, ?, ?)",
      input.runId,
      input.stepId,
      input.question,
      this.now(),
    );
    this.emitRunChangeById(input.runId);
    return toQuestion(this.get("SELECT * FROM questions WHERE id = ?", id)!);
  }

  /** Records the operator's reply on every unanswered question of the run; returns the questions answered. */
  answerQuestions(runId: number, reply: string): Question[] {
    return this.transaction(() => {
      const open = this.openQuestions(runId);
      const at = this.now();
      for (const q of open) this.run("UPDATE questions SET reply = ?, replied_at = ? WHERE id = ?", reply, at, q.id);
      if (open.length > 0) this.emitRunChangeById(runId);
      return open.map((q) => ({ ...q, reply, repliedAt: at }));
    });
  }

  /** Records the operator's reply on one question. */
  answerQuestion(id: number, reply: string): void {
    const row = this.get("SELECT run_id FROM questions WHERE id = ?", id);
    if (!row) return;
    this.run("UPDATE questions SET reply = ?, replied_at = ? WHERE id = ?", reply, this.now(), id);
    this.emitRunChangeById(row.run_id as number);
  }

  /** All questions of a run, oldest first. */
  listQuestions(runId: number): Question[] {
    return this.all("SELECT * FROM questions WHERE run_id = ? ORDER BY id", runId).map(toQuestion);
  }

  /** Questions of a run that have no reply yet, oldest first. */
  openQuestions(runId: number): Question[] {
    return this.all("SELECT * FROM questions WHERE run_id = ? AND reply IS NULL ORDER BY id", runId).map(toQuestion);
  }

  private emitRunChangeById(runId: number): void {
    if (this.listeners.size === 0) return;
    const r = this.get("SELECT id, project_id, task_id FROM runs WHERE id = ?", runId);
    if (r) this.emitChange(this.runChange({ id: runId, projectId: r.project_id as number, taskId: r.task_id as string }));
  }

  // Review findings

  addFinding(input: NewFinding): Finding {
    const id = this.run(
      `INSERT INTO review_findings (run_id, step_id, severity, file, line, summary, scenario)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.runId,
      input.stepId,
      input.severity,
      input.file ?? null,
      input.line ?? null,
      input.summary,
      input.scenario ?? null,
    );
    return toFinding(this.get("SELECT * FROM review_findings WHERE id = ?", id)!);
  }

  listFindings(runId: number, filter: { status?: FindingStatus; severity?: FindingSeverity } = {}): Finding[] {
    const clauses = ["run_id = ?"];
    const params: SQLInputValue[] = [runId];
    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.severity) {
      clauses.push("severity = ?");
      params.push(filter.severity);
    }
    return this.all(`SELECT * FROM review_findings WHERE ${clauses.join(" AND ")} ORDER BY id`, ...params).map(toFinding);
  }

  setFindingStatus(id: number, status: FindingStatus): void {
    this.run("UPDATE review_findings SET status = ? WHERE id = ?", status, id);
  }

  // Resumes

  /** Records a resume of a blocked run. */
  addResume(input: NewResume): Resume {
    const id = this.run(
      `INSERT INTO resumes (run_id, role, round, actor, turns, minutes, budget_usd, last_step_id, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.runId,
      input.role,
      input.round,
      input.actor,
      input.turns,
      input.minutes,
      input.budgetUsd,
      input.lastStepId,
      input.at ?? this.now(),
    );
    const run = this.get("SELECT project_id, task_id FROM runs WHERE id = ?", input.runId);
    if (run) this.emitChange(this.runChange({ id: input.runId, projectId: run.project_id as number, taskId: run.task_id as string }));
    return toResume(this.get("SELECT * FROM resumes WHERE id = ?", id)!);
  }

  getResume(id: number): Resume | undefined {
    const r = this.get("SELECT * FROM resumes WHERE id = ?", id);
    return r && toResume(r);
  }

  /** A run's resumes, oldest first. */
  listResumes(runId: number): Resume[] {
    return this.all("SELECT * FROM resumes WHERE run_id = ? ORDER BY id", runId).map(toResume);
  }

  /**
   * The run's newest resume when no step has started it yet, or undefined. Only the newest counts: an
   * older resume that blocked before its step was created is superseded and never applies later.
   */
  pendingResume(runId: number): Resume | undefined {
    const newest = this.listResumes(runId).at(-1);
    if (!newest) return undefined;
    const used = this.get("SELECT 1 AS n FROM steps WHERE run_id = ? AND resume_id = ? LIMIT 1", runId, newest.id);
    return used ? undefined : newest;
  }

  // Decisions

  addDecision(input: { runId: number; kind: DecisionKind; comment?: string; at?: EpochMs }): Decision {
    const id = this.run(
      "INSERT INTO decisions (run_id, kind, comment, at) VALUES (?, ?, ?, ?)",
      input.runId,
      input.kind,
      input.comment ?? null,
      input.at ?? this.now(),
    );
    return toDecision(this.get("SELECT * FROM decisions WHERE id = ?", id)!);
  }

  listDecisions(runId: number): Decision[] {
    return this.all("SELECT * FROM decisions WHERE run_id = ? ORDER BY at, id", runId).map(toDecision);
  }

  // Project warnings and task holds

  /** Sets a warning for a project; one warning per kind. Keeps updatedAt when nothing changed. */
  setProjectWarning(projectId: number, kind: string, message: string): void {
    const existing = this.get("SELECT message FROM project_warnings WHERE project_id = ? AND kind = ?", projectId, kind);
    if (existing && existing.message === message) return;
    this.run(
      `INSERT INTO project_warnings (project_id, kind, message, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(project_id, kind) DO UPDATE SET message = excluded.message, updated_at = excluded.updated_at`,
      projectId,
      kind,
      message,
      this.now(),
    );
    this.emitProjectChange(projectId);
  }

  /** Removes a warning; emits a project change only when a row was removed. */
  clearProjectWarning(projectId: number, kind: string): void {
    const result = this.db.prepare("DELETE FROM project_warnings WHERE project_id = ? AND kind = ?").run(projectId, kind);
    if (Number(result.changes) > 0) this.emitProjectChange(projectId);
  }

  listProjectWarnings(projectId: number): ProjectWarning[] {
    return this.all("SELECT * FROM project_warnings WHERE project_id = ? ORDER BY kind", projectId).map((r) => ({
      projectId: r.project_id as number,
      kind: r.kind as string,
      message: r.message as string,
      updatedAt: r.updated_at as number,
    }));
  }

  /** Sets the single hold for a task (replacing any previous one). */
  setTaskHold(projectId: number, taskId: string, kind: string, message: string, details: unknown = {}): void {
    const existing = this.getTaskHold(projectId, taskId);
    if (existing && existing.kind === kind && existing.message === message) return;
    this.run(
      `INSERT INTO task_holds (project_id, task_id, kind, message, details, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, task_id) DO UPDATE SET kind = excluded.kind, message = excluded.message,
         details = excluded.details, updated_at = excluded.updated_at`,
      projectId,
      taskId,
      kind,
      message,
      json(details),
      this.now(),
    );
  }

  clearTaskHold(projectId: number, taskId: string): void {
    this.run("DELETE FROM task_holds WHERE project_id = ? AND task_id = ?", projectId, taskId);
  }

  getTaskHold(projectId: number, taskId: string): TaskHold | undefined {
    const r = this.get("SELECT * FROM task_holds WHERE project_id = ? AND task_id = ?", projectId, taskId);
    return r && toHold(r);
  }

  listTaskHolds(projectId: number): TaskHold[] {
    return this.all("SELECT * FROM task_holds WHERE project_id = ? ORDER BY task_id", projectId).map(toHold);
  }

  // Events

  appendEvent(input: NewEvent): StoredEvent {
    const id = this.run(
      "INSERT INTO events (project_id, task_id, kind, payload, at) VALUES (?, ?, ?, ?, ?)",
      input.projectId,
      input.taskId ?? null,
      input.kind,
      json(input.payload ?? {}),
      this.now(),
    );
    const event = toEvent(this.get("SELECT * FROM events WHERE id = ?", id)!);
    const payloadRunId = (event.payload as { runId?: unknown } | null)?.runId;
    this.emitChange({
      kind: "event",
      id,
      projectId: event.projectId,
      ...(event.taskId === null ? {} : { taskId: event.taskId }),
      ...(typeof payloadRunId === "number" ? { runId: payloadRunId } : {}),
    });
    return event;
  }

  listUnprocessedEvents(limit?: number): StoredEvent[] {
    const sql = "SELECT * FROM events WHERE processed = 0 ORDER BY id" + (limit === undefined ? "" : " LIMIT ?");
    return this.all(sql, ...(limit === undefined ? [] : [limit])).map(toEvent);
  }

  listEvents(filter: { projectId?: number; taskId?: string; kind?: string; limit?: number } = {}): StoredEvent[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];
    if (filter.projectId !== undefined) {
      clauses.push("project_id = ?");
      params.push(filter.projectId);
    }
    if (filter.taskId !== undefined) {
      clauses.push("task_id = ?");
      params.push(filter.taskId);
    }
    if (filter.kind !== undefined) {
      clauses.push("kind = ?");
      params.push(filter.kind);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    params.push(filter.limit ?? -1);
    return this.all(`SELECT * FROM events ${where} ORDER BY id DESC LIMIT ?`, ...params).map(toEvent);
  }

  markEventProcessed(id: number): void {
    this.run("UPDATE events SET processed = 1 WHERE id = ?", id);
  }

  /** Returns the oldest unprocessed events and marks them processed in one transaction. */
  consumeEvents(limit?: number): StoredEvent[] {
    return this.transaction(() => {
      const events = this.listUnprocessedEvents(limit);
      for (const e of events) this.markEventProcessed(e.id);
      return events.map((e) => ({ ...e, processed: true }));
    });
  }

  // Held writes

  /** Queues a backlog write for a project; ordinals increase per project. */
  enqueueHeldWrite(projectId: number, payload: unknown): HeldWrite {
    return this.transaction(() => {
      const next = this.get("SELECT COALESCE(MAX(ordinal), 0) + 1 AS n FROM held_writes WHERE project_id = ?", projectId)!.n as number;
      const id = this.run(
        "INSERT INTO held_writes (project_id, ordinal, payload, created_at) VALUES (?, ?, ?, ?)",
        projectId,
        next,
        json(payload),
        this.now(),
      );
      return toHeldWrite(this.get("SELECT * FROM held_writes WHERE id = ?", id)!);
    });
  }

  /** Unflushed writes for a project in the order they were queued. */
  listPendingHeldWrites(projectId: number): HeldWrite[] {
    return this.all("SELECT * FROM held_writes WHERE project_id = ? AND flushed_at IS NULL ORDER BY ordinal", projectId).map(toHeldWrite);
  }

  markHeldWriteFlushed(id: number): void {
    this.run("UPDATE held_writes SET flushed_at = ? WHERE id = ?", this.now(), id);
  }
}

function toHold(r: Row): TaskHold {
  return {
    projectId: r.project_id as number,
    taskId: r.task_id as string,
    kind: r.kind as string,
    message: r.message as string,
    details: JSON.parse(r.details as string),
    updatedAt: r.updated_at as number,
  };
}
