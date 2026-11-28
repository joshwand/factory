import type { BacklogAdapter } from "../backlog/adapter.js";
import type { TaskDetail } from "../backlog/schemas.js";
import type { Budgets, Models, ProjectConfig } from "../config/schema.js";
import { buildGuardHook } from "../guard/hook.js";
import { checkBacklogUntouched } from "../guard/backlog-check.js";
import { createRunWorktree, type CreateRunWorktreeOptions, type RunWorktree } from "../git/worktrees.js";
import { FACTORY_ABORTED_SUBTYPE, type SessionResult, type SessionRunner } from "../runner/types.js";
import type { Project, Run, Step, Store } from "../store/index.js";
import {
  COMMENT_AUTHOR,
  ENGINE_EVENT,
  FACTORY_LIMIT_REASONS,
  INTERRUPTED_NOTE,
  LIMIT_SUBTYPES,
  MAX_STEP_ATTEMPTS,
  RESUMABLE_RUN_STATES,
  RUN_STATE,
  SETUP_COMMAND_TIMEOUT_MS,
  STEP_ROLE,
  STEP_STATE,
  UNKNOWN_SESSION_ID,
  backlogRevertedComment,
  blockedComment,
  claimComment,
  minutesToMs,
} from "./constants.js";
import { BlockRun, prepareWorktree } from "./prepare.js";
import {
  buildImplementPrompt,
  formatMissingSummaryNotes,
  formatSummaryNotes,
  implementSummarySchema,
  type ImplementSummary,
} from "./prompt.js";

/** The slice of the backlog adapter the engine uses. */
export type EngineBacklog = Pick<BacklogAdapter, "getTask" | "setStatus" | "addComment" | "appendNotes">;

/** Everything the engine needs to act for one project. */
export interface EngineProject {
  /** Absolute path of the main checkout. */
  path: string;
  config: ProjectConfig;
  /** The backlog folder relative to the repo root (LoadedProject.backlogDir). */
  backlogDir: string;
  backlog: EngineBacklog;
}

export type CreateWorktreeFn = (options: CreateRunWorktreeOptions) => Promise<RunWorktree>;

export interface RunEngineOptions {
  store: Store;
  runner: SessionRunner;
  factoryHome: string;
  factoryVersion: string;
  /** Returns the project's config and backlog access, or undefined when it is no longer available. */
  resolveProject: (project: Project) => Promise<EngineProject | undefined>;
  /** Global budgets and models; a project's own values override them. */
  budgets: Budgets;
  models: Models;
  createWorktree?: CreateWorktreeFn;
  /** Per-command timeout for worktree.setup; defaults to SETUP_COMMAND_TIMEOUT_MS. */
  setupTimeoutMs?: number;
  /** Environment the setup commands' allowlist is applied to; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Called for engine diagnostics that have no other home (such as a failed comment write). */
  log?: (message: string) => void;
}

/**
 * Moves queued runs through claimed, worktree, prepare and implement to awaiting-human, one run at
 * a time, oldest first. Every state change and every step row is written to the store
 * before the work it describes starts.
 */
export class RunEngine {
  private readonly createWorktree: CreateWorktreeFn;
  private loop: Promise<void> | undefined;
  private stopped = true;
  private abort: AbortController | undefined;

  constructor(private readonly options: RunEngineOptions) {
    this.createWorktree = options.createWorktree ?? createRunWorktree;
  }

  /** Allows kick() to process runs. */
  start(): void {
    this.stopped = false;
    this.kick();
  }

  /**
   * Aborts the running session, if any, and resolves once the loop has ended. The aborted step is left
   * interrupted and the run is not blocked, so the next start resumes it.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.abort?.abort();
    await this.loop;
  }

  /** Call when a run was queued (or at startup); begins draining unless a drain is in progress. */
  kick(): void {
    if (this.stopped || this.loop) return;
    this.loop = this.drain().finally(() => {
      this.loop = undefined;
    });
  }

  /** Resolves when the current drain (if any) has finished. */
  idle(): Promise<void> {
    return this.loop ?? Promise.resolve();
  }

  /** Processes runs until none are left. Never runs two runs at once. */
  async drain(): Promise<void> {
    while (!this.stopped && (await this.processNext())) {
      // keep going
    }
  }

  /** The run to work on next: a mid-flight run to resume first, otherwise the oldest queued one. */
  nextRun(): Run | undefined {
    const open = this.options.store.listOpenRuns();
    return (
      open.find((r) => RESUMABLE_RUN_STATES.includes(r.state)) ?? open.find((r) => r.state === RUN_STATE.queued)
    );
  }

  /** Processes one run to awaiting-human or blocked. Returns it, or null when nothing is runnable. */
  async processNext(): Promise<Run | null> {
    if (this.abort) throw new Error("engine is already processing a run");
    const run = this.nextRun();
    if (!run) return null;
    this.abort = new AbortController();
    try {
      await this.process(run);
    } finally {
      this.abort = undefined;
    }
    return this.options.store.getRun(run.id)!;
  }

  private async process(initial: Run): Promise<void> {
    const { store } = this.options;
    let currentStep = "claim";
    const project = store.getProject(initial.projectId);
    try {
      if (!project) throw new BlockRun(`project ${initial.projectId} is not in the store`);
      const ctx = await this.options.resolveProject(project);
      if (!ctx) throw new BlockRun(`project ${project.mainPath} is not available (disabled or invalid config)`);
      this.markInterrupted(initial);

      const done = (role: string) => store.listSteps(initial.id).some((s) => s.role === role && s.state === STEP_STATE.done);

      if (!done(STEP_ROLE.claim)) {
        currentStep = STEP_ROLE.claim;
        await this.step(initial.id, STEP_ROLE.claim, RUN_STATE.claimed, async () => {
          const { statusMap } = ctx.config;
          await ctx.backlog.setStatus(initial.taskId, statusMap.active);
          await ctx.backlog.addComment(
            initial.taskId,
            claimComment(this.options.factoryVersion, initial.id, STEP_ROLE.worktree),
            COMMENT_AUTHOR,
          );
        });
      }
      if (!done(STEP_ROLE.worktree)) {
        currentStep = STEP_ROLE.worktree;
        await this.step(initial.id, STEP_ROLE.worktree, RUN_STATE.worktree, async () => {
          if (store.getRun(initial.id)!.worktreePath) return;
          const wt = await this.createWorktree({
            mainCheckout: ctx.path,
            factoryHome: this.options.factoryHome,
            projectSlug: project.slug,
            taskId: initial.taskId,
            runNumber: initial.runNumber,
            baseBranch: ctx.config.baseBranch,
          });
          store.updateRun(initial.id, { branch: wt.branch, worktreePath: wt.path, baseSha: wt.baseSha });
        });
      }
      if (!done(STEP_ROLE.prepare)) {
        currentStep = STEP_ROLE.prepare;
        await this.step(initial.id, STEP_ROLE.prepare, RUN_STATE.prepare, async () => {
          const run = store.getRun(initial.id)!;
          const result = await prepareWorktree({
            mainCheckout: ctx.path,
            worktreePath: run.worktreePath!,
            factoryHome: this.options.factoryHome,
            runId: initial.id,
            copyFiles: ctx.config.worktree.copyFiles,
            setup: ctx.config.worktree.setup,
            envAllow: ctx.config.worktree.envAllow,
            env: this.options.env,
            commandTimeoutMs: this.options.setupTimeoutMs ?? SETUP_COMMAND_TIMEOUT_MS,
          });
          store.appendEvent({
            projectId: run.projectId,
            taskId: run.taskId,
            kind: ENGINE_EVENT.prepareFinished,
            payload: {
              runId: run.id,
              copied: result.copied,
              commands: result.commands.map((c) => ({ ...c })),
            },
          });
        });
      }
      currentStep = STEP_ROLE.implement;
      await this.implement(initial.id, ctx);
    } catch (err) {
      if (this.abort?.signal.aborted) return;
      await this.block(initial.id, currentStep, err instanceof BlockRun ? err.message : describe(err), project);
    }
  }

  /** Turns steps left running by a stopped process into interrupted steps. */
  private markInterrupted(run: Run): void {
    const { store } = this.options;
    for (const s of store.listSteps(run.id)) {
      if (s.state === STEP_STATE.running) {
        store.updateStep(s.id, { state: STEP_STATE.interrupted, endedAt: Date.now() });
      }
    }
  }

  /** Persists the run state and a running step row, then runs fn and records the outcome. */
  private async step<T>(runId: number, role: string, runState: string, fn: (step: Step) => Promise<T>): Promise<T> {
    const { store } = this.options;
    if (this.abort?.signal.aborted) throw new EngineAborted();
    const step = store.transaction(() => {
      this.setRunState(runId, runState);
      return store.createStep({ runId, role, state: STEP_STATE.running, startedAt: Date.now() });
    });
    try {
      const result = await fn(step);
      store.updateStep(step.id, { state: STEP_STATE.done, endedAt: Date.now() });
      return result;
    } catch (err) {
      if (err instanceof EngineAborted || this.abort?.signal.aborted) {
        store.updateStep(step.id, { state: STEP_STATE.interrupted, endedAt: Date.now() });
      } else {
        store.updateStep(step.id, { state: STEP_STATE.failed, endedAt: Date.now(), error: describe(err) });
      }
      throw err;
    }
  }

  private setRunState(runId: number, state: string): void {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    if (run.state === state) return;
    store.transaction(() => {
      store.updateRun(runId, { state });
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.stateChanged,
        payload: { runId, from: run.state, to: state },
      });
    });
  }

  private async implement(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    const previous = store.listSteps(runId).filter((s) => s.role === STEP_ROLE.implement);
    if (previous.some((s) => s.state === STEP_STATE.done)) {
      // A finished session is never rerun; only the hand-off to review was cut short.
      await this.handOffToReview(runId, run.taskId, ctx);
      return;
    }
    if (previous.length >= MAX_STEP_ATTEMPTS) {
      throw new BlockRun(`implement was interrupted ${previous.length} times; not rerunning`);
    }
    const interruptedBefore = previous.at(-1)?.state === STEP_STATE.interrupted;
    const resumeSessionId = interruptedBefore ? (previous.at(-1)?.sessionId ?? undefined) : undefined;

    const { config } = ctx;
    const budgets = { ...this.options.budgets, ...config.budgets };
    const models = config.models ?? this.options.models;
    const remainingUsd = budgets.perRunUsd - store.getRunCostUsd(runId);
    if (remainingUsd <= 0) throw new BlockRun(`run budget of $${budgets.perRunUsd} is spent`);

    const task: TaskDetail = await ctx.backlog.getTask(run.taskId);
    await this.step(runId, STEP_ROLE.implement, RUN_STATE.implement, async (step) => {
      store.updateStep(step.id, { model: models.implement });
      const worktreePath = run.worktreePath!;
      const result = await this.options.runner.run({
        stepId: step.id,
        taskId: run.taskId,
        step: STEP_ROLE.implement,
        title: task.title,
        prompt: buildImplementPrompt(task, interruptedBefore ? INTERRUPTED_NOTE : undefined),
        cwd: worktreePath,
        model: models.implement,
        resumeSessionId,
        extraEnvAllow: config.worktree.envAllow,
        outputSchema: implementSummarySchema,
        signal: this.abort?.signal,
        preToolUseHooks: [buildGuardHook({ worktreePath, backlogDir: ctx.backlogDir })],
        limits: {
          maxTurns: budgets.perStepTurns,
          maxBudgetUsd: remainingUsd,
          wallClockMs: minutesToMs(budgets.perStepMinutes),
        },
      });
      if (result.exitSubtype === FACTORY_ABORTED_SUBTYPE) throw new EngineAborted();
      const reason = failureReason(result);
      if (reason) throw new BlockRun(reason);
      await this.recordImplementOutcome(runId, store.getStep(step.id)?.sessionId ?? undefined, result, ctx);
    });

    await this.handOffToReview(runId, run.taskId, ctx);
  }

  /** After a successful implement session: reverts backlog edits (commenting on them) and appends the summary to the notes. */
  private async recordImplementOutcome(
    runId: number,
    stepSessionId: string | undefined,
    result: SessionResult<ImplementSummary>,
    ctx: EngineProject,
  ): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;

    const check = await checkBacklogUntouched({
      worktreePath: run.worktreePath!,
      baseRef: run.baseSha!,
      backlogDir: ctx.backlogDir,
    });
    if (!check.clean) {
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.backlogReverted,
        payload: { runId, paths: check.paths, reverted: check.reverted },
      });
      if (!check.reverted) {
        throw new BlockRun(`agent changed files under the backlog folder and they could not be reverted: ${check.paths.join(", ")}`);
      }
      await ctx.backlog.addComment(run.taskId, backlogRevertedComment(runId, check.paths), COMMENT_AUTHOR);
    }

    const sessionId = result.sessionId ?? stepSessionId ?? UNKNOWN_SESSION_ID;
    const output = result.output;
    const notes =
      output?.ok === true
        ? formatSummaryNotes(sessionId, output.value)
        : formatMissingSummaryNotes(sessionId, output && !output.ok ? output.message : undefined, result.resultText);
    try {
      await ctx.backlog.appendNotes(run.taskId, notes);
    } catch (err) {
      this.options.log?.(`could not append notes to ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
  }

  /** Until verify and review exist the finished implement step hands the task to review. */
  private async handOffToReview(runId: number, taskId: string, ctx: EngineProject): Promise<void> {
    await ctx.backlog.setStatus(taskId, ctx.config.statusMap.review);
    this.setRunState(runId, RUN_STATE.awaitingHuman);
  }

  /** Moves the run to blocked and tells the task why. Comment failures are logged, not thrown. */
  private async block(runId: number, step: string, reason: string, project: Project | undefined): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    store.transaction(() => {
      store.updateRun(runId, { outcome: reason });
      this.setRunState(runId, RUN_STATE.blocked);
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.blocked,
        payload: { runId, step, reason },
      });
    });
    try {
      const ctx = project && (await this.options.resolveProject(project));
      await ctx?.backlog.addComment(run.taskId, blockedComment(runId, step, reason), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment on ${run.taskId} for blocked run ${runId}: ${describe(err)}`);
    }
  }
}

/** Thrown inside a step when the engine was stopped; the step ends interrupted and the run stays resumable. */
class EngineAborted extends Error {
  constructor() {
    super("engine stopped");
  }
}

/** Why a finished session counts as a failure, or undefined when it succeeded. */
export function failureReason(result: SessionResult): string | undefined {
  if (result.limitHit) return FACTORY_LIMIT_REASONS[result.limitHit] ?? `limit reached: ${result.limitHit}`;
  const sdkLimit = LIMIT_SUBTYPES[result.exitSubtype];
  if (sdkLimit) return sdkLimit;
  if (result.isError) return result.error ?? `session ended with ${result.exitSubtype}`;
  return undefined;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
