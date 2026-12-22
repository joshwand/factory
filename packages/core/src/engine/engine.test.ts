import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openThreads } from "./threads.js";
import { criteriaEditArgs } from "../backlog/adapter.js";
import { mergeRunPlan, runPlanEndMarker, runPlanHeading } from "../backlog/plan.js";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import { git as gitOut } from "../git/exec.js";
import { diffRun } from "../git/worktrees.js";
import { FACTORY_ABORTED_SUBTYPE, type SDKMessage, type SessionResult, type SessionRunInput, type SessionRunner } from "../runner/types.js";
import { Store, type Project, type Run } from "../store/index.js";
import { commitDriveGuidance, gitIn, makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import {
  ENGINE_EVENT,
  blockedResumeNote,
  INTERRUPTED_NOTE,
  limitResumeNote,
  submissionsUsedNote,
  MAX_STEP_ATTEMPTS,
  NOT_REPORTED_STEP_TEXT,
  OPERATOR_QUESTION_RECORDED_TEXT,
  OPERATOR_QUESTION_SERVER,
  OPERATOR_QUESTION_TOOL,
  SUBMIT_REPORT_TOOL,
  RESUMABLE_RUN_STATES,
  RUN_STATE,
  STATEMENT_KIND,
  STEP_STATE,
} from "./constants.js";
import { planStepShoulds } from "./statements.js";
import {
  ENGINE_LOG,
  ReplyError,
  RoundError,
  SendBackError,
  RunEngine,
  type EngineBacklog,
  type EngineLogger,
  type RunEngineOptions,
} from "./engine.js";
import { saveCheck, SaveCheckError } from "./check-log.js";
import { replyableQuestions } from "./open-questions.js";
import { createQuestionCollector } from "./operator-question.js";
import { fixSummarySchema } from "./fix.js";
import { planOutputSchema, planStepOutputSchema, verificationPlanMarkdown } from "./plan.js";
import { numberItems } from "./task-items.js";
import { storedVerifyReportSchema } from "./verify-report.js";
import { ASK_OPERATOR_INSTRUCTION, buildVerifyPrompt, devServerRestartedNote, implementSummarySchema } from "./prompt.js";
import { evidenceOutputDir, prepareOutputDir } from "./prepare.js";

const VERSION = "v-test";
const TEST_WEB_PORT = 4321;
const ALWAYS_LOAD_META_KEY = "anthropic/alwaysLoad";

function okResult(overrides: Partial<SessionResult> = {}): SessionResult {
  return {
    sessionId: "sess-1",
    exitSubtype: "success",
    limitHit: null,
    isError: false,
    error: null,
    resultText: "done",
    turns: 3,
    costUsd: 0.5,
    ...overrides,
  };
}

/** A verify session's default result: a valid report with nothing to say. */
function emptyVerifyResult(): SessionResult {
  return okResult({ sessionId: "sess-verify", output: { ok: true, value: { writeUp: "verified", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] } } });
}

/** A review session's default result: a valid review that blocks nothing. */
function cleanReviewResult(): SessionResult {
  return okResult({
    sessionId: "sess-review",
    output: { ok: true, value: { review: "## Review\nLooks fine.", summary: "Nothing blocks merging." } },
  });
}

/** A fix session's default result: a valid summary. */
function cleanFixResult(): SessionResult {
  return okResult({
    sessionId: "sess-fix",
    output: { ok: true, value: { changed: "fixed it", verified: "reran checks", left: "", evidence: "fix.log: the rerun", verdicts: [] } },
  });
}

/** A plan session's default result: a valid plan with no context paths. */
function planResult(overrides: Record<string, unknown> = {}): SessionResult {
  return okResult({
    sessionId: "sess-plan",
    output: {
      ok: true,
      value: {
        specSummary: "No open decisions.",
        implementationPlan: "1. Do the thing",
        verificationPlan: "### AC1\nWill run the tests",
        context: [],
        contextEmptyReason: "the repo is empty",
        existingPlan: { verdict: "none", reason: "the task has no plan" },
        ...overrides,
      },
    },
  });
}

class FakeRunner implements SessionRunner {
  /** Inputs of implement sessions. */
  inputs: SessionRunInput[] = [];
  /** Inputs of verify sessions. */
  verifyInputs: SessionRunInput[] = [];
  /** Inputs of review sessions. */
  reviewInputs: SessionRunInput[] = [];
  /** Inputs of fix sessions. */
  fixInputs: SessionRunInput[] = [];
  /** Inputs of plan sessions. */
  planInputs: SessionRunInput[] = [];
  /** Inputs of the base-tests sessions. */
  baseInputs: SessionRunInput[] = [];
  /** What a base-tests session returns; the default reports nothing. */
  baseBehavior: FakeRunner["behavior"] = () => okResult({ output: { ok: true, value: { results: [], summary: "" } } });
  active = 0;
  maxActive = 0;
  /** When true, a verify result's `output` is handed in through submit_report; tests that script their own submissions turn it off. */
  autoSubmit = true;
  /** Sessions with step "implement" use `behavior`; sessions with step "verify" use `verifyBehavior`. */
  constructor(
    private behavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = () => okResult(),
    private verifyBehavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = emptyVerifyResult,
    private reviewBehavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = cleanReviewResult,
    private fixBehavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = cleanFixResult,
    private planBehavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = () => planResult(),
  ) {}
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    const inputsByStep: Record<string, SessionRunInput[]> = { review: this.reviewInputs, verify: this.verifyInputs, fix: this.fixInputs, plan: this.planInputs, "base-tests": this.baseInputs };
    (inputsByStep[input.step] ?? this.inputs).push(input as SessionRunInput);
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      await new Promise((r) => setTimeout(r, 1));
      const behaviors: Record<string, FakeRunner["behavior"]> = { review: this.reviewBehavior, verify: this.verifyBehavior, fix: this.fixBehavior, plan: this.planBehavior, "base-tests": this.baseBehavior };
      const behavior = behaviors[input.step] ?? this.behavior;
      const result = await behavior(input as SessionRunInput);
      // A verify session hands in its report through submit_report, as the real agent does; a result's `output` stands for that report.
      if (this.autoSubmit && input.step === "verify" && result.output?.ok === true) await submitReport(input as SessionRunInput, result.output.value);
      if (result.sessionId) store.recordSessionMetrics(input.stepId, { sessionId: result.sessionId });
      return result as SessionResult<T>;
    } finally {
      this.active--;
    }
  }
}

class FakeBacklog implements EngineBacklog {
  async createTask(): Promise<{ id: string }> { throw new Error("createTask is not expected in this test"); }
  statuses: Array<{ taskId: string; status: string }> = [];
  comments: Array<{ taskId: string; text: string; author: string }> = [];
  failComment = false;
  notes: Array<{ taskId: string; text: string }> = [];
  acceptanceCriteria = [{ index: 1, text: "It works", checked: false }];
  definitionOfDone = [{ index: 1, text: "Docs updated", checked: false }];
  references = ["docs/design.md"];
  /** Parent and labels per task id; tasks not listed have no parent and no labels. */
  taskLinks: Record<string, { parentTaskId?: string; labels?: string[] }> = {};
  implementationPlan: string | null = null;
  /** The task's status as getTask reports it. */
  taskStatus: string = TEST_STATUSES.ready;
  plans: Array<{ taskId: string; text: string }> = [];
  async mergePlan(taskId: string, runId: number, text: string) {
    this.plans.push({ taskId, text: mergeRunPlan(this.implementationPlan, runId, text) });
    return { status: "applied" } as const;
  }
  criteriaEdits: Array<{ taskId: string; remove: unknown[]; amend: unknown[]; add: string[] }> = [];
  /** When set, editCriteria rejects with this message. */
  failEditCriteria: string | undefined;
  /** When set, editCriteria holds the write the way the adapter does while the main checkout is off its base branch. */
  holdEditCriteria: string | undefined;
  /** Applies the edit to `acceptanceCriteria` the way the real adapter does: stale changes are skipped and the list keeps its order. */
  async editCriteria(
    taskId: string,
    changes: { remove: readonly { number: number; text: string }[]; amend: readonly { number: number; text: string; newText: string }[]; add: readonly string[] },
  ) {
    if (this.failEditCriteria) throw new Error(this.failEditCriteria);
    if (this.holdEditCriteria) return { status: "held", held: {} as never, branch: this.holdEditCriteria } as const;
    const args = criteriaEditArgs({ kind: "edit-criteria", taskId, ...changes }, numberItems("ac", this.acceptanceCriteria));
    if (args.length === 0) return { status: "applied" } as const;
    this.criteriaEdits.push({ taskId, remove: [...changes.remove], amend: [...changes.amend], add: [...changes.add] });
    const texts = args.filter((_, i) => args[i - 1] === "--acceptance-criteria");
    this.acceptanceCriteria = texts.map((text, i) => ({ index: i + 1, text, checked: false }));
    return { status: "applied" } as const;
  }
  async appendNotes(taskId: string, text: string) {
    this.notes.push({ taskId, text });
    return { status: "applied" } as const;
  }
  summaries: Array<{ taskId: string; text: string }> = [];
  async setFinalSummary(taskId: string, text: string) {
    this.summaries.push({ taskId, text });
    return { status: "applied" } as const;
  }
  async checkItems() {
    return { status: "applied" } as const;
  }
  async setLabels() {
    return { status: "applied" } as const;
  }
  async getTask(taskId: string) {
    return {
      id: taskId,
      title: `Title ${taskId}`,
      status: this.taskStatus,
      assignees: [],
      labels: this.taskLinks[taskId]?.labels ?? [],
      parentTaskId: this.taskLinks[taskId]?.parentTaskId,
      dependencies: [],
      description: "Do the thing",
      comments: [],
      acceptanceCriteria: this.acceptanceCriteria,
      definitionOfDone: this.definitionOfDone,
      references: this.references,
      implementationPlan: this.implementationPlan,
    } as never;
  }
  async listTasks() {
    return Object.entries(this.taskLinks)
      .filter(([, link]) => link.parentTaskId !== undefined)
      .map(([id, link]) => ({ id, title: `Title ${id}`, status: "Done", assignees: [], labels: link.labels ?? [], dependencies: [], parentTaskId: link.parentTaskId })) as never;
  }
  async setStatus(taskId: string, status: string) {
    this.statuses.push({ taskId, status });
    return { status: "applied" } as const;
  }
  async addComment(taskId: string, text: string, author: string) {
    if (this.failComment) throw new Error("comment failed");
    this.comments.push({ taskId, text, author });
    return { status: "applied" } as const;
  }
}

let home: string;
let repo: string;
let store: Store;
let project: Project;
let backlog: FakeBacklog;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-engine-home-"));
  repo = await makeGitRepo("factory-engine-repo-");
  await commitDriveGuidance(repo);
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: repo, slug: "proj" });
  backlog = new FakeBacklog();
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
  await rm(repo, { recursive: true, force: true });
});

interface LogLine {
  level: "info" | "warn" | "error";
  message: string;
  fields: Record<string, unknown>;
}

function recordingLogger(): { logger: EngineLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  const at = (level: LogLine["level"]) => (message: string, fields: Record<string, unknown> = {}) => {
    lines.push({ level, message, fields });
  };
  return { logger: { info: at("info"), warn: at("warn"), error: at("error") }, lines };
}

function engine(
  runner: SessionRunner,
  config: Record<string, unknown> = {},
  setupTimeoutMs?: number,
  log?: (message: string) => void,
  extra: Partial<RunEngineOptions> = {},
) {
  return new RunEngine({
    ...extra,
    setupTimeoutMs,
    log,
    env: process.env,
    webPort: () => TEST_WEB_PORT,
    store,
    runner,
    factoryHome: home,
    factoryVersion: VERSION,
    budgets: budgetsSchema.parse({}),
    models: modelsSchema.parse({}),
    resolveProject: async () => ({ path: repo, config: testConfig(config), backlogDir: "backlog", backlog }),
  });
}

/** A queued run that factory had already claimed before the plan step existed: it runs no plan step. */
/** The stored results of a run with statement rows: factory's judged verdicts, in the shape `evidence_results` rows had, with artifacts relative to the round's folder. */
const judgedOf = (runId: number, round?: number) =>
  store
    .listStatements(runId, round === undefined ? {} : { round })
    .filter((r) => r.kind === "verdict" && r.author === "factory" && r.data !== null && "artifacts" in (r.data as object))
    .map((r) => {
      const d = r.data as { source?: string; number?: number; check?: string; text: string; artifacts: string[]; note: string };
      return { kind: d.source ?? "check", number: d.number ?? null, name: d.check ?? null, text: d.text, result: r.status, artifacts: d.artifacts, note: d.note };
    });

const queue = (taskId: string) => {
  const run = queueUnclaimed(taskId);
  store.createStep({ runId: run.id, role: "claim", state: STEP_STATE.done, startedAt: Date.now() });
  return run;
};

/** A queued run whose plan was approved and not yet claimed: the engine claims it and goes on to implement. */
const queueApproved = (taskId: string) => {
  const run = queueUnclaimed(taskId);
  store.createStep({ runId: run.id, role: "plan", state: STEP_STATE.done, startedAt: Date.now() });
  return run;
};

/** Replaces the run's done plan step with one that stores an approved plan with the given verification plan. */
const savePlanOutput = (runId: number, verificationPlan: string) => {
  const existing = store.listSteps(runId).find((s) => s.role === "plan");
  const step = existing ?? store.createStep({ runId, role: "plan", state: STEP_STATE.done, startedAt: Date.now() });
  store.saveStepOutput(step.id, {
    implementationPlan: "1. Do it",
    verificationPlan,
    context: [],
    contextEmptyReason: "none needed",
    existingPlan: { verdict: "none", reason: "no plan" },
    missingContext: [],
  });
};

/** A queued run as the trigger makes it: not claimed, so the engine plans it first. */
const queueUnclaimed = (taskId: string) =>
  store.createRun({ projectId: project.id, taskId, state: RUN_STATE.queued, factoryVersion: VERSION });

describe("RunEngine", () => {
  it("moves a queued run through claimed, worktree and implement to awaiting-human", async () => {
    const run = queueApproved("TASK-1");
    const runner = new FakeRunner((input) => {
      // State and step row are persisted before the session starts.
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.implement);
      expect(store.getStep(input.stepId)!.state).toBe(STEP_STATE.running);
      return okResult();
    });
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(finished!.branch).toBe("factory/TASK-1-r1");
    expect(existsSync(finished!.worktreePath!)).toBe(true);
    expect(finished!.baseSha).toMatch(/^[0-9a-f]{40}$/);
    expect(runner.inputs[0]!.cwd).toBe(finished!.worktreePath);
    expect(runner.inputs[0]!.prompt).toContain("It works");
    expect(runner.inputs[0]!.prompt).toContain("Do the thing");

    const steps = store.listSteps(run.id);
    expect(steps.map((s) => [s.role, s.state])).toEqual([
      ["plan", "done"],
      ["worktree", "done"],
      ["prepare", "done"],
      ["claim", "done"],
      ["base-sync", "done"],
      ["implement", "done"],
      ["sync", "done"],
      ["verify", "done"],
      ["review", "done"],
      ["evidence", "done"],
    ]);
    const transitions = store
      .listEvents({ projectId: project.id })
      .reverse()
      .filter((e) => e.kind === "run.stateChanged")
      .map((e) => (e.payload as { to: string }).to);
    expect(transitions).toEqual(["worktree", "prepare", "claimed", "sync", "implement", "sync", "verify", "review", "evidence", "awaiting-human"]);

    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active, TEST_STATUSES.review]);
    expect(backlog.comments).toHaveLength(1);
    expect(backlog.comments[0]!.text).toBe(`executor: factory ${VERSION}\nrun: ${run.id}\nstarting: implement`);
    // The ready status is the trigger; factory must never write it.
    expect(backlog.statuses.some((s) => s.status === TEST_STATUSES.ready)).toBe(false);
  });

  describe("transition log", () => {
    it("logs every state change and step start and end for a run from queued to awaiting-human", async () => {
      const run = queueApproved("TASK-30");
      const { logger, lines } = recordingLogger();
      const runner = new FakeRunner(() => okResult({ sessionId: "sess-log" }));
      await engine(runner, {}, undefined, undefined, { logger }).processNext();

      expect(lines.map((l) => `${l.level} ${l.message} ${l.fields.step ?? l.fields.to}`)).toEqual([
        `info ${ENGINE_LOG.runState} worktree`,
        `info ${ENGINE_LOG.stepStarted} worktree`,
        `info ${ENGINE_LOG.stepEnded} worktree`,
        `info ${ENGINE_LOG.runState} prepare`,
        `info ${ENGINE_LOG.stepStarted} prepare`,
        `info ${ENGINE_LOG.stepEnded} prepare`,
        `info ${ENGINE_LOG.runState} claimed`,
        `info ${ENGINE_LOG.stepStarted} claim`,
        `info ${ENGINE_LOG.stepEnded} claim`,
        `info ${ENGINE_LOG.runState} sync`,
        `info ${ENGINE_LOG.stepStarted} base-sync`,
        `info ${ENGINE_LOG.stepEnded} base-sync`,
        `info ${ENGINE_LOG.runState} implement`,
        `info ${ENGINE_LOG.stepStarted} implement`,
        `info ${ENGINE_LOG.stepEnded} implement`,
        `info ${ENGINE_LOG.runState} sync`,
        `info ${ENGINE_LOG.stepStarted} sync`,
        `info ${ENGINE_LOG.stepEnded} sync`,
        `info ${ENGINE_LOG.runState} verify`,
        `info ${ENGINE_LOG.stepStarted} verify`,
        `info ${ENGINE_LOG.verifySubmission} verify`,
        `info ${ENGINE_LOG.stepEnded} verify`,
        `info ${ENGINE_LOG.runState} review`,
        `info ${ENGINE_LOG.stepStarted} review`,
        `info ${ENGINE_LOG.stepEnded} review`,
        `info ${ENGINE_LOG.runState} evidence`,
        `info ${ENGINE_LOG.stepStarted} evidence`,
        `info ${ENGINE_LOG.stepEnded} evidence`,
        `info ${ENGINE_LOG.runState} awaiting-human`,
      ]);
      for (const l of lines) expect(l.fields).toMatchObject({ project: "proj", taskId: "TASK-30", runId: run.id });
      expect(lines[0]!.fields).toMatchObject({ from: "queued", to: "worktree" });
      const implementEnd = lines.find((l) => l.message === ENGINE_LOG.stepEnded && l.fields.step === "implement")!;
      expect(implementEnd.fields).toMatchObject({
        state: "done",
        sessionId: "sess-log",
        model: modelsSchema.parse({}).implement,
      });
      const claimEnd = lines.find((l) => l.message === ENGINE_LOG.stepEnded && l.fields.step === "claim")!;
      expect(claimEnd.fields).not.toHaveProperty("sessionId");
    });

    it("logs the turns of an agent step from the step row", async () => {
      queue("TASK-31");
      const { logger, lines } = recordingLogger();
      const runner = new FakeRunner((input) => {
        store.recordSessionMetrics(input.stepId, { turns: 7, costUsd: 0.25 });
        return okResult();
      });
      await engine(runner, {}, undefined, undefined, { logger }).processNext();
      const end = lines.find((l) => l.message === ENGINE_LOG.stepEnded && l.fields.step === "implement")!;
      expect(end.fields).toMatchObject({ turns: 7, costUsd: 0.25 });
    });

    describe("credential source warning", () => {
      const initMessage = (apiKeySource: string) =>
        ({ type: "system", subtype: "init", session_id: "s", apiKeySource }) as unknown as SDKMessage;
      const credentialWarnings = (lines: LogLine[]) => lines.filter((l) => l.message === ENGINE_LOG.nonSubscriptionCredential);

      const sourceRun = async (taskId: string, authSource: string | null) => {
        const run = queue(taskId);
        const { logger, lines } = recordingLogger();
        const runner = new FakeRunner((input) => {
          if (authSource !== null) input.onMessage?.(initMessage(authSource));
          return okResult();
        });
        await engine(runner, {}, undefined, undefined, { logger }).processNext();
        return { run, warnings: credentialWarnings(lines) };
      };

      it("warns with run id, step id, role and the source for an API key source", async () => {
        const { run, warnings } = await sourceRun("TASK-34", "ANTHROPIC_API_KEY");
        const stepRow = store.listSteps(run.id).find((s) => s.role === "implement")!;
        expect(warnings).toHaveLength(1);
        expect(warnings[0]!.level).toBe("warn");
        expect(warnings[0]!.fields).toMatchObject({ runId: run.id, stepId: stepRow.id, step: "implement", authSource: "ANTHROPIC_API_KEY" });
      });

      it("warns when the init message arrives, before the step ends", async () => {
        queue("TASK-37");
        const { logger, lines } = recordingLogger();
        let seenMidStep: number | undefined;
        const runner = new FakeRunner((input) => {
          input.onMessage?.(initMessage("ANTHROPIC_API_KEY"));
          seenMidStep = credentialWarnings(lines).length;
          return okResult();
        });
        await engine(runner, {}, undefined, undefined, { logger }).processNext();
        expect(seenMidStep).toBe(1);
      });

      it("warns once when the session sends init twice", async () => {
        queue("TASK-38");
        const { logger, lines } = recordingLogger();
        const runner = new FakeRunner((input) => {
          input.onMessage?.(initMessage("ANTHROPIC_API_KEY"));
          input.onMessage?.(initMessage("ANTHROPIC_API_KEY"));
          return okResult();
        });
        await engine(runner, {}, undefined, undefined, { logger }).processNext();
        expect(credentialWarnings(lines)).toHaveLength(1);
      });

      it("warns exactly once when the step then throws, and the step still fails with its own error", async () => {
        const run = queue("TASK-39");
        const { logger, lines } = recordingLogger();
        const runner = new FakeRunner((input) => {
          input.onMessage?.(initMessage("ANTHROPIC_API_KEY"));
          throw new Error("session exploded");
        });
        await engine(runner, {}, undefined, undefined, { logger }).processNext();
        expect(credentialWarnings(lines)).toHaveLength(1);
        const stepRow = store.listSteps(run.id).find((s) => s.role === "implement")!;
        expect(stepRow.state).toBe(STEP_STATE.failed);
        expect(stepRow.error).toContain("session exploded");
      });

      it("warns exactly once when the engine is stopped mid-step", async () => {
        const run = queue("TASK-40");
        const { logger, lines } = recordingLogger();
        let markStarted: () => void = () => {};
        const started = new Promise<void>((resolve) => (markStarted = resolve));
        const runner = new FakeRunner(async (input) => {
          input.onMessage?.(initMessage("apiKeyHelper"));
          markStarted();
          await new Promise<void>((resolve) => input.signal!.addEventListener("abort", () => resolve()));
          return okResult({ exitSubtype: "factory_aborted", isError: true, error: "session aborted by factory" });
        });
        const eng = engine(runner, {}, undefined, undefined, { logger });
        eng.start();
        await started;
        await eng.stop();
        expect(credentialWarnings(lines)).toHaveLength(1);
        expect(credentialWarnings(lines)[0]!.fields).toMatchObject({ authSource: "apiKeyHelper", runId: run.id });
        expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.interrupted);
      });

      it("does not let a failing logger change the step outcome", async () => {
        const run = queue("TASK-41");
        const throwing: EngineLogger = {
          info: () => {},
          error: () => {},
          warn: () => {
            throw new Error("log sink down");
          },
        };
        const runner = new FakeRunner((input) => {
          input.onMessage?.(initMessage("ANTHROPIC_API_KEY"));
          return okResult();
        });
        await engine(runner, {}, undefined, undefined, { logger: throwing }).processNext();
        expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.done);
      });

      it("does not warn for the subscription sources none and oauth or when no init arrived", async () => {
        expect((await sourceRun("TASK-35", "none")).warnings).toEqual([]);
        expect((await sourceRun("TASK-41", "oauth")).warnings).toEqual([]);
        expect((await sourceRun("TASK-36", null)).warnings).toEqual([]);
      });
    });

    it("logs a failed step at error and the blocked run at warn, both with the reason", async () => {
      const run = queue("TASK-32");
      const { logger, lines } = recordingLogger();
      await engine(new FakeRunner(), { worktree: { setup: ["echo broke >&2; exit 3"] } }, undefined, undefined, { logger }).processNext();

      const failed = lines.find((l) => l.message === ENGINE_LOG.stepFailed)!;
      expect(failed.level).toBe("error");
      expect(failed.fields).toMatchObject({ step: "prepare", runId: run.id, taskId: "TASK-32", project: "proj" });
      expect(String(failed.fields.error)).toContain("exited with code 3");
      const blocked = lines.find((l) => l.message === ENGINE_LOG.runBlocked)!;
      expect(blocked.level).toBe("warn");
      expect(blocked.fields).toMatchObject({ step: "prepare", runId: run.id, taskId: "TASK-32", project: "proj" });
      expect(String(blocked.fields.reason)).toContain("exited with code 3");
      expect(lines.at(-1)!.fields).toMatchObject({ to: "blocked" });
    });

    it("logs a run blocked by an agent session failure with its reason", async () => {
      queue("TASK-33");
      const { logger, lines } = recordingLogger();
      const runner = new FakeRunner(() => okResult({ isError: true, error: "boom", exitSubtype: "error_during_execution" }));
      await engine(runner, {}, undefined, undefined, { logger }).processNext();
      const blocked = lines.find((l) => l.message === ENGINE_LOG.runBlocked)!;
      expect(blocked.level).toBe("warn");
      expect(blocked.fields).toMatchObject({ step: "implement", reason: "boom" });
    });
  });

  describe("prepare step", () => {
    it("copies configured files and records command output under the run's prepare folder", async () => {
      await writeFile(join(repo, ".env.local"), "SECRET=1\n");
      await mkdir(join(repo, "cfg"), { recursive: true });
      await writeFile(join(repo, "cfg", "a.json"), "{}");
      const run = queue("TASK-20");
      const runner = new FakeRunner();
      const finished = await engine(runner, {
        worktree: { copyFiles: [".env.local", "cfg/a.json"], setup: ["echo hello-out; echo hello-err >&2", "echo second"] },
      }).processNext();

      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      const wt = finished!.worktreePath!;
      expect(await readFile(join(wt, ".env.local"), "utf8")).toBe("SECRET=1\n");
      expect(await readFile(join(wt, "cfg", "a.json"), "utf8")).toBe("{}");
      const dir = prepareOutputDir(home, run.id);
      expect(dir).toBe(join(home, "runs", String(run.id), "prepare"));
      expect((await readdir(dir)).sort()).toEqual(["01-setup.log", "02-setup.log"]);
      const first = await readFile(join(dir, "01-setup.log"), "utf8");
      expect(first).toContain("hello-out");
      expect(first).toContain("hello-err");
      expect(first).toContain("[exit code: 0]");
      expect(runner.inputs).toHaveLength(1);
    });

    it("blocks the run, naming the command and exit code, when a setup command fails", async () => {
      const run = queue("TASK-21");
      const runner = new FakeRunner();
      const finished = await engine(runner, { worktree: { setup: ["echo ok", "echo broke >&2; exit 3", "echo never"] } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(runner.inputs).toHaveLength(0);
      const text = backlog.comments.at(-1)!.text;
      expect(text).toContain("blocked: prepare");
      expect(text).toContain("echo broke >&2; exit 3");
      expect(text).toContain("exited with code 3");
      expect(text).toContain(`runs/${run.id}/prepare/02-setup.log under the factory home`);
      expect(text).not.toContain(home);
      expect(store.listSteps(run.id).find((s) => s.role === "prepare")!.state).toBe(STEP_STATE.failed);
      const dir = prepareOutputDir(home, run.id);
      expect((await readdir(dir)).sort()).toEqual(["01-setup.log", "02-setup.log"]);
      expect(await readFile(join(dir, "02-setup.log"), "utf8")).toContain("broke");
    });

    it("blocks a setup command that exceeds the timeout", async () => {
      queue("TASK-22");
      const finished = await engine(new FakeRunner(), { worktree: { setup: ["sleep 30"] } }, 200).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(backlog.comments.at(-1)!.text).toContain("timed out");
      expect(backlog.comments.at(-1)!.text).toContain("sleep 30");
    });

    it("blocks when a copy file is missing from the main checkout", async () => {
      queue("TASK-23");
      const runner = new FakeRunner();
      const finished = await engine(runner, { worktree: { copyFiles: ["nope.env"] } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(runner.inputs).toHaveLength(0);
      expect(backlog.comments.at(-1)!.text).toContain('"nope.env" does not exist');
    });

    it("rejects a copy file that resolves outside the checkout", async () => {
      queue("TASK-24");
      const finished = await engine(new FakeRunner(), { worktree: { copyFiles: ["../outside.txt"] } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(backlog.comments.at(-1)!.text).toContain("outside the checkout");
    });

    it("passes only allowlisted variables to setup commands", async () => {
      queue("TASK-25");
      const marker = join(home, "env-out.txt");
      const eng = new RunEngine({
        store,
        runner: new FakeRunner(),
        factoryHome: home,
        factoryVersion: VERSION,
        budgets: budgetsSchema.parse({}),
        models: modelsSchema.parse({}),
        env: { ...process.env, FACTORY_TEST_ALLOWED: "yes", FACTORY_TEST_DENIED: "no" },
        webPort: () => TEST_WEB_PORT,
        resolveProject: async () => ({
          path: repo,
          backlogDir: "backlog",
          backlog,
          config: testConfig({
            worktree: { envAllow: ["FACTORY_TEST_ALLOWED"], setup: [`echo "$FACTORY_TEST_ALLOWED/$FACTORY_TEST_DENIED" > ${marker}`] },
          }),
        }),
      });
      await eng.processNext();
      expect((await readFile(marker, "utf8")).trim()).toBe("yes/");
    });

    it("does not repeat a done prepare step on resume", async () => {
      const run = queue("TASK-26");
      const first = await engine(new FakeRunner(() => okResult({ isError: true, error: "x" })), {
        worktree: { setup: ["echo once"] },
      }).processNext();
      expect(first!.state).toBe(RUN_STATE.blocked);
      store.updateRun(run.id, { state: RUN_STATE.implement, outcome: undefined });
      const stepId = store.listSteps(run.id).find((s) => s.role === "implement")!.id;
      store.updateStep(stepId, { state: STEP_STATE.interrupted });
      await engine(new FakeRunner(), { worktree: { setup: ["echo once"] } }).processNext();
      expect(store.listSteps(run.id).filter((s) => s.role === "prepare")).toHaveLength(1);
    });
  });

  describe("stop", () => {
    it("leaves an aborted implement step interrupted and the run resumable by a second engine", async () => {
      const run = queue("TASK-60");
      let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
      const runner = new FakeRunner(async (input) => {
        markStarted();
        await new Promise<void>((resolve) => input.signal!.addEventListener("abort", () => resolve()));
        return okResult({ exitSubtype: "factory_aborted", isError: true, error: "session aborted by factory" });
      });
      const first = engine(runner);
      first.start();
      await started;
      await first.stop();

      const aborted = store.getRun(run.id)!;
      expect(aborted.state).toBe(RUN_STATE.implement);
      expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.interrupted);
      expect(backlog.comments.some((c) => c.text.includes("blocked"))).toBe(false);

      const second = engine(new FakeRunner(() => okResult()));
      const finished = await second.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(store.listSteps(run.id).filter((s) => s.role === "implement").map((s) => s.state)).toEqual(["interrupted", "done"]);
    });
  });

  describe("implement step", () => {
    it("includes definition of done and references in the prompt and requests a structured summary", async () => {
      queue("TASK-30");
      const runner = new FakeRunner();
      await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      expect(prompt).toContain("## Definition of done\n1. Docs updated");
      expect(prompt).toContain("## References\n- docs/design.md");
      expect(prompt).toContain("Commit your work on the current branch at checkpoints");
      expect(runner.inputs[0]!.outputSchema).toBeDefined();
    });

    /** A queued run, claimed, with a done plan step that stores the given plan output. */
    const queueWithPlan = (taskId: string, overrides: Record<string, unknown> = {}) => {
      const run = queue(taskId);
      const step = store.createStep({ runId: run.id, role: "plan", state: STEP_STATE.done, startedAt: Date.now() });
      store.saveStepOutput(step.id, {
        implementationPlan: "1. Change a.ts",
        verificationPlan: "### AC1\nWill run the tests",
        context: [{ path: "src/a.ts", why: "the file to change" }],
        existingPlan: { verdict: "none", reason: "no plan" },
        missingContext: [],
        ...overrides,
      });
      return run;
    };

    it("asks for the checks' output in the run's evidence folder and no longer asks for a verification plan", async () => {
      queue("TASK-34");
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      const evidenceDir = join(home, "runs", String(finished!.id), "evidence");
      expect(prompt).toContain(`in the evidence folder: ${evidenceDir}`);
      expect((await stat(evidenceDir)).isDirectory()).toBe(true);
      expect(prompt).toContain("`evidence`");
      expect(prompt).not.toContain("write a verification plan");
      expect(prompt).not.toContain("verification-plan.md");
      expect(prompt).not.toContain("`verificationPlan`");
      expect(prompt).not.toContain("factory keeps the existing text");
      expect(prompt).not.toContain("## Existing implementation plan");
      expect(prompt).toContain("No approved plan is stored for this run");
    });

    it("carries the approved plan with the context list first, then the implementation and verification plans", async () => {
      queueWithPlan("TASK-34B", { context: [{ path: "src/a.ts", why: "the file to change" }] });
      const runner = new FakeRunner();
      await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      const iContext = prompt.indexOf("### Read these first");
      const iImpl = prompt.indexOf("### Implementation plan\n1. Change a.ts");
      const iVerify = prompt.indexOf("### Verification plan\n### AC1\nWill run the tests");
      expect(iContext).toBeGreaterThan(-1);
      expect(iContext).toBeLessThan(iImpl);
      expect(iImpl).toBeLessThan(iVerify);
      expect(prompt).toContain("Before anything else, read each of these files and folders");
      expect(prompt).toContain("- src/a.ts");
      expect(prompt.indexOf("## Approved plan")).toBeLessThan(prompt.indexOf("## Description"));
    });

    it("tells the agent to ask the operator before departing materially from the approved plan", async () => {
      queueWithPlan("TASK-34C");
      const runner = new FakeRunner();
      await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      expect(prompt).toContain("depart from it materially");
      expect(prompt).toContain("call the `ask_operator` tool before you go ahead");
    });

    it("checks the context paths again before the session and reports a missing one in the prompt and the task notes", async () => {
      await writeFile(join(repo, "README.md"), "readme\n");
      await gitIn(repo, "add", "README.md");
      await gitIn(repo, "commit", "-q", "-m", "add readme");
      queueWithPlan("TASK-34D", {
        context: [
          { path: "src/a.ts", why: "the file to change" },
          { path: "README.md", why: "the project readme" },
        ],
      });
      const runner = new FakeRunner();
      await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      expect(prompt).toContain("- src/a.ts (missing from the worktree): the file to change");
      expect(prompt).not.toContain("README.md (missing");
      expect(backlog.notes[0]!.text).toContain("context paths from the approved plan missing from the worktree:\n- src/a.ts");
      expect(backlog.notes[0]!.text).not.toContain("README.md");
    });

    it("does not list the rejected context paths of the stored plan in the implement prompt", async () => {
      queueWithPlan("TASK-34R", { rejectedContext: [{ path: "/etc/passwd", reason: "absolute path outside the worktree and the run evidence folders" }] });
      const runner = new FakeRunner();
      await engine(runner).processNext();
      expect(runner.inputs[0]!.prompt).not.toContain("/etc/passwd");
    });

    it("adds no missing-context note when every context path exists", async () => {
      await writeFile(join(repo, "README.md"), "readme\n");
      await gitIn(repo, "add", "README.md");
      await gitIn(repo, "commit", "-q", "-m", "add readme");
      queueWithPlan("TASK-34E", { context: [{ path: "README.md", why: "the project readme" }] });
      const runner = new FakeRunner();
      await engine(runner).processNext();
      expect(runner.inputs[0]!.prompt).not.toContain("(missing from the worktree)");
      expect(backlog.notes.some((n) => n.text.includes("missing from the worktree"))).toBe(false);
    });

    it("does not write the Implementation Plan field or a plan file note when implement ends", async () => {
      queue("TASK-35");
      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-plan",
          output: { ok: true, value: { changed: "c", verified: "v", left: "", evidence: "tests.log: test run" } },
        }),
      );
      await engine(runner).processNext();
      expect(backlog.plans).toEqual([]);
      expect(backlog.notes[0]!.text).toContain("Evidence: tests.log: test run");
      expect(backlog.notes[0]!.text).not.toContain("Plan file");
    });

    it("drops verificationPlan from the implement and fix summary schemas", () => {
      expect(Object.keys(implementSummarySchema.shape)).toEqual(["changed", "verified", "left", "evidence"]);
      expect(Object.keys(fixSummarySchema.shape)).toEqual(["changed", "verified", "left", "evidence", "verdicts"]);
    });

    it("appends the structured summary to the notes, prefixed with the session id", async () => {
      queue("TASK-31");
      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-xyz",
          output: { ok: true, value: { changed: "added X", verified: "ran tests", left: "nothing", evidence: "tests.log: tests" } },
        }),
      );
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(backlog.notes.slice(0, 1)).toEqual([
        { taskId: "TASK-31", text: "Session sess-xyz:\nChanged: added X\nVerified: ran tests\nLeft: nothing\nEvidence: tests.log: tests" },
      ]);
    });

    it("logs a session factory ended after its output and says so in the notes", async () => {
      queue("TASK-38");
      const logged: string[] = [];
      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-cut",
          exitSubtype: "factory_ended_after_output",
          resultText: null,
          output: { ok: true, value: { changed: "c", verified: "v", left: "", verificationPlan: "plan", evidence: "tests.log: tests" } },
        }),
      );
      const finished = await engine(runner, {}, undefined, (m) => logged.push(m)).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(logged.some((l) => l.includes("implement session ended by factory after it returned its output"))).toBe(true);
      expect(backlog.notes[0]!.text).toContain("The session was ended by factory after it returned its output");
    });

    it("hands off with a fallback note when the structured output is missing", async () => {
      queue("TASK-32");
      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-abc",
          resultText: "I did stuff",
          output: { ok: false, kind: "missing", message: "no structured output" },
        }),
      );
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(backlog.statuses.at(-1)!.status).toBe(TEST_STATUSES.review);
      expect(backlog.notes).toHaveLength(3);
      expect(backlog.notes[0]!.text).toBe(
        "Session sess-abc:\nStructured summary was missing (no structured output).\nResult: I did stuff",
      );
    });

    it("passes the guard hook to the runner", async () => {
      queue("TASK-33");
      const runner = new FakeRunner();
      await engine(runner).processNext();
      const hooks = runner.inputs[0]!.preToolUseHooks!;
      expect(hooks).toHaveLength(1);
      const hook = hooks[0]!.hooks[0]!;
      const worktree = runner.inputs[0]!.cwd;
      const denied = await hook(
        { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: join(worktree, "backlog", "x.md") } } as never,
        undefined,
        { signal: new AbortController().signal },
      );
      expect(JSON.stringify(denied)).toContain("deny");
    });

    it("reverts agent changes under the backlog folder, comments, and still reaches awaiting-human", async () => {
      const run = queue("TASK-34");
      const runner = new FakeRunner(async (input) => {
        await mkdir(join(input.cwd, "backlog", "tasks"), { recursive: true });
        await writeFile(join(input.cwd, "backlog", "tasks", "task-34 - x.md"), "edited");
        return okResult();
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(existsSync(join(finished!.worktreePath!, "backlog", "tasks", "task-34 - x.md"))).toBe(false);
      const comment = backlog.comments.at(-1)!.text;
      expect(comment).toContain("reverted");
      expect(comment).toContain("backlog/tasks/task-34 - x.md");
      const events = store.listEvents({ projectId: project.id }).filter((e) => e.kind === "run.backlogReverted");
      expect(events).toHaveLength(1);
      expect(store.getRun(run.id)!.outcome ?? null).toBeNull();
      expect(backlog.statuses.at(-1)!.status).toBe(TEST_STATUSES.review);
    });
  });

  it("blocks the run and comments when the session throws", async () => {
    const run = queueApproved("TASK-2");
    const finished = await engine(
      new FakeRunner(() => {
        throw new Error("boom");
      }),
    ).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toBe("boom");
    const implement = store.listSteps(run.id).find((s) => s.role === "implement")!;
    expect(implement.state).toBe(STEP_STATE.failed);
    expect(implement.error).toBe("boom");
    expect(backlog.comments.at(-1)!.text).toContain("blocked: implement");
    expect(backlog.comments.at(-1)!.text).toContain("reason: boom");
    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);
  });

  it.each([
    [{ exitSubtype: "error_max_turns", isError: true }, "max turns"],
    [{ exitSubtype: "error_max_budget_usd", isError: true }, "max budget"],
    [{ exitSubtype: "factory_wall_clock", limitHit: "wall_clock", isError: true }, "wall-clock"],
    [{ exitSubtype: "factory_max_turns", limitHit: "turns", isError: true }, "turn limit"],
  ] as const)("blocks on limit result %j", async (overrides, text) => {
    const run = queueApproved("TASK-3");
    const finished = await engine(new FakeRunner(() => okResult(overrides as Partial<SessionResult>))).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.comments.at(-1)!.text).toContain(text);
    expect(backlog.statuses.map((s) => s.status)).not.toContain(TEST_STATUSES.review);
    expect(store.getRun(run.id)!.outcome).toContain(text);
  });

  it("blocks on a non-limit error result with its message", async () => {
    queue("TASK-4");
    const finished = await engine(
      new FakeRunner(() => okResult({ exitSubtype: "error_during_execution", isError: true, error: "crashed" })),
    ).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.comments.at(-1)!.text).toContain("reason: crashed");
  });

  it("blocks when the claim write fails", async () => {
    const run = queueApproved("TASK-5");
    backlog.setStatus = async () => {
      throw new Error("backlog down");
    };
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(store.listSteps(run.id).map((st) => [st.role, st.state])).toEqual([
      ["plan", "done"],
      ["worktree", "done"],
      ["prepare", "done"],
      ["claim", "failed"],
    ]);
  });

  it("still blocks when the blocked comment cannot be written", async () => {
    queueApproved("TASK-6");
    backlog.failComment = true;
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
  });

  it("reruns an interrupted implement step, resuming its session with a note", async () => {
    const run = queue("TASK-7");
    // Let a first pass create the worktree, then leave implement running as a crash would.
    const first = await engine(
      new FakeRunner(() => {
        throw new Error("placeholder");
      }),
    ).processNext();
    const stepId = store.listSteps(run.id).find((s) => s.role === "implement")!.id;
    store.updateRun(run.id, { state: RUN_STATE.implement, outcome: undefined });
    store.updateStep(stepId, { state: STEP_STATE.running, sessionId: "sess-prev", error: undefined });
    expect(first!.worktreePath).toBeTruthy();
    backlog.statuses = [];
    backlog.comments = [];

    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(1);
    expect(runner.inputs[0]!.resumeSessionId).toBe("sess-prev");
    expect(runner.inputs[0]!.prompt).toBe(INTERRUPTED_NOTE);
    const implement = store.listSteps(run.id).filter((s) => s.role === "implement");
    expect(implement.map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    // Claim and worktree are not repeated.
    expect(backlog.comments).toHaveLength(0);
    expect(store.listSteps(run.id).filter((s) => s.role === "worktree")).toHaveLength(1);
  });

  /** Records on the blocked run's failed step the exit subtype the real runner stores for a turn limit. */
  const recordTurnLimit = (runId: number, role: string) => {
    const failed = store.listSteps(runId).filter((st) => role === st.role && st.state === STEP_STATE.failed).at(-1)!;
    store.updateStep(failed.id, { exitSubtype: "error_max_turns" });
  };

  it("sends only the stopped-by note when an implement step blocked on a limit is resumed", async () => {
    const run = queue("TASK-7B");
    const first = await engine(new FakeRunner(() => okResult({ sessionId: "sess-lim", exitSubtype: "factory_max_turns", limitHit: "turns", isError: true }))).processNext();
    expect(first!.state).toBe(RUN_STATE.blocked);
    recordTurnLimit(run.id, "implement");
    const eng = engine(new FakeRunner());
    await eng.resumeRun(run.id, "web", { turns: 99 });
    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs[0]!.resumeSessionId).toBe("sess-lim");
    expect(runner.inputs[0]!.prompt).toBe(limitResumeNote("turn limit"));
  });

  it("sends only the note that names the reason when an implement step blocked on an error is resumed", async () => {
    const run = queue("TASK-7D");
    const first = engine(new FakeRunner(() => okResult({ sessionId: "sess-err", exitSubtype: "error_during_execution", isError: true, error: "crashed" })));
    expect((await first.processNext())!.state).toBe(RUN_STATE.blocked);
    await first.resumeRun(run.id, "web", {});
    const runner = new FakeRunner();
    await engine(runner).processNext();
    expect(runner.inputs[0]!.resumeSessionId).toBe("sess-err");
    expect(runner.inputs[0]!.prompt).toBe(blockedResumeNote("crashed"));
  });

  it("sends only the stopped-by note when a verify step blocked on a limit is resumed", async () => {
    const run = queue("TASK-7E");
    const first = engine(new FakeRunner(undefined, () => okResult({ sessionId: "sess-vlim", exitSubtype: "factory_max_turns", limitHit: "turns", isError: true })));
    expect((await first.processNext())!.state).toBe(RUN_STATE.blocked);
    recordTurnLimit(run.id, "verify");
    await first.resumeRun(run.id, "web", { turns: 99 });
    const runner = new FakeRunner();
    await engine(runner).processNext();
    expect(runner.verifyInputs[0]!.resumeSessionId).toBe("sess-vlim");
    expect(runner.verifyInputs[0]!.prompt).toBe(limitResumeNote("turn limit"));
  });

  it("sends the full prompt and the interrupted note when the interrupted implement step has no session id", async () => {
    const run = queue("TASK-7C");
    await engine(
      new FakeRunner(() => {
        throw new Error("placeholder");
      }),
    ).processNext();
    const stepId = store.listSteps(run.id).find((s) => s.role === "implement")!.id;
    store.updateRun(run.id, { state: RUN_STATE.implement, outcome: undefined });
    store.updateStep(stepId, { state: STEP_STATE.running, sessionId: undefined, error: undefined });
    const runner = new FakeRunner();
    await engine(runner).processNext();
    expect(runner.inputs[0]!.resumeSessionId).toBeUndefined();
    expect(runner.inputs[0]!.prompt).toContain(INTERRUPTED_NOTE);
    expect(runner.inputs[0]!.prompt.length).toBeGreaterThan(INTERRUPTED_NOTE.length + 500);
  });

  it("does not rerun a finished implement session when only the evidence step was cut short", async () => {
    const run = queue("TASK-9");
    await engine(new FakeRunner()).processNext();
    // As if factoryd stopped while the evidence step was running.
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    store.updateStep(store.listSteps(run.id).find((s) => s.role === "evidence")!.id, { state: STEP_STATE.interrupted });
    backlog.statuses = [];

    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(0);
    expect(backlog.statuses).toEqual([{ taskId: "TASK-9", status: TEST_STATUSES.review }]);
    expect(store.listSteps(run.id).filter((s) => s.role === "implement")).toHaveLength(1);
  });

  it("blocks a run whose implement step was interrupted too many times", async () => {
    const run = queue("TASK-8");
    await engine(new FakeRunner(() => okResult({ isError: true, error: "x" }))).processNext();
    const stepId = store.listSteps(run.id).find((s) => s.role === "implement")!.id;
    for (let i = 1; i < MAX_STEP_ATTEMPTS; i++) {
      store.createStep({ runId: run.id, role: "implement", state: STEP_STATE.interrupted });
    }
    store.updateStep(stepId, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.implement });
    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(runner.inputs).toHaveLength(0);
    expect(backlog.comments.at(-1)!.text).toContain("not rerunning");
  });

  it("processes queued runs one at a time, oldest first, and resumes mid-flight runs before queued ones", async () => {
    const a = queue("TASK-10");
    const b = queue("TASK-11");
    const c = queue("TASK-12");
    const order: string[] = [];
    const runner = new FakeRunner((input) => {
      order.push(input.taskId);
      return okResult();
    });
    const eng = engine(runner);
    eng.start();
    await eng.idle();
    await eng.stop();
    expect(order).toEqual(["TASK-10", "TASK-11", "TASK-12"]);
    expect(runner.maxActive).toBe(1);
    for (const r of [a, b, c]) expect(store.getRun(r.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(await eng.processNext()).toBeNull();
  });

  it("kick() during an active drain is not lost", async () => {
    const first = queue("TASK-60");
    const runner = new FakeRunner();
    const eng = engine(runner);
    const original = store.listOpenRuns.bind(store);
    let second: Run | undefined;
    // On the drain's final look for work, a run is queued and kick() is called while the drain is still active.
    store.listOpenRuns = () => {
      const open = original();
      if (open.every((r) => r.state === RUN_STATE.awaitingHuman) && !second) {
        second = queue("TASK-61");
        eng.kick();
      }
      return open;
    };
    eng.start();
    await eng.idle();
    expect(second).toBeDefined();
    expect(store.getRun(first.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(store.getRun(second!.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(2);
  });

  it("kick() processes a run queued after start", async () => {
    const runner = new FakeRunner();
    const eng = engine(runner);
    eng.start();
    await eng.idle();
    const run = queue("TASK-13");
    eng.kick();
    await eng.idle();
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    await eng.stop();
  });

  it("blocks when the run budget is already spent", async () => {
    const run = queue("TASK-14");
    const eng = engine(new FakeRunner(() => okResult({ costUsd: 20 })));
    // First pass records cost on the step, as the real runner does.
    const runner = new FakeRunner((input) => {
      store.updateStep(input.stepId, { costUsd: 20 });
      return okResult();
    });
    await engine(runner).processNext();
    const spent = store.listSteps(run.id).find((s) => s.role === "implement")!;
    store.updateStep(spent.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.implement });
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.comments.at(-1)!.text).toContain("budget");
  });
});

/** Calls the ask_operator tool of the factory MCP server a step was given, as the agent would. */
async function askOperator(input: SessionRunInput, question: string) {
  const server = input.mcpServers?.[OPERATOR_QUESTION_SERVER] as unknown as {
    instance: { _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }> };
  };
  return server.instance._registeredTools[OPERATOR_QUESTION_TOOL]!.handler({ question }, {});
}

/** Calls the submit_report tool of the factory MCP server a step was given, as the agent would, and returns its answer. */
async function submitReport(input: SessionRunInput, candidate: unknown): Promise<{ accepted: boolean; attempt: string; remaining: number; message: string; errors?: { path: string; reason: string; guidance: string }[] }> {
  const server = input.mcpServers?.[OPERATOR_QUESTION_SERVER] as unknown as {
    instance: { _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<{ content: { text: string }[] }> }> };
  };
  const result = await server.instance._registeredTools[SUBMIT_REPORT_TOOL]!.handler(candidate, {});
  return JSON.parse(result.content[0]!.text);
}

/** The run's verify submission events, oldest first. */
function submissionEvents(runId: number): { outcome: string; attempt: number; correctable?: boolean; reasons: string[]; guidance?: string[]; stepId: number; path?: string }[] {
  return store
    .listEvents({ kind: ENGINE_EVENT.verifySubmission })
    .map((e) => e.payload as { runId: number; outcome: string; attempt: number; correctable?: boolean; reasons: string[]; guidance?: string[]; stepId: number; path?: string })
    .filter((p) => p.runId === runId)
    .reverse();
}

const askingRunner = (...questions: string[]) =>
  new FakeRunner(async (input) => {
    for (const q of questions) await askOperator(input, q);
    return okResult({ sessionId: "sess-ask", resultText: "waiting" });
  });

/** Leaves a run asked and awaiting-human, then returns it. */
async function askedRun(taskId: string, ...questions: string[]) {
  const run = queue(taskId);
  await engine(askingRunner(...questions)).processNext();
  return run;
}

describe("operator questions", () => {
  it("records a question and returns the end-your-turn text", () => {
    const collector = createQuestionCollector();
    return collector.askOperator.handler({ question: "Which branch?" }, {}).then((result) => {
      expect(collector.questions).toEqual(["Which branch?"]);
      expect(result.content).toEqual([{ type: "text", text: OPERATOR_QUESTION_RECORDED_TEXT }]);
      expect(Object.keys(collector.mcpServers)).toEqual([OPERATOR_QUESTION_SERVER]);
    });
  });

  it("marks the ask_operator tool as always loaded so it is not deferred behind tool search", () => {
    const collector = createQuestionCollector();
    const server = collector.mcpServers[OPERATOR_QUESTION_SERVER] as unknown as {
      instance: { _registeredTools: Record<string, { _meta?: Record<string, unknown> }> };
    };
    expect(server.instance._registeredTools[OPERATOR_QUESTION_TOOL]?._meta?.[ALWAYS_LOAD_META_KEY]).toBe(true);
  });

  it("passes the factory MCP server and the ask instruction to the implement step", async () => {
    queue("TASK-30");
    const runner = new FakeRunner();
    await engine(runner).processNext();
    expect(Object.keys(runner.inputs[0]!.mcpServers ?? {})).toEqual([OPERATOR_QUESTION_SERVER]);
    expect(runner.inputs[0]!.prompt).toContain(ASK_OPERATOR_INSTRUCTION);
  });

  it("marks the step asked, waits for the operator, stores and comments the question", async () => {
    const run = queueApproved("TASK-31");
    const finished = await engine(askingRunner("Use sqlite or files?")).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    const implement = store.listSteps(run.id).filter((s) => s.role === "implement");
    expect(implement.map((s) => s.state)).toEqual([STEP_STATE.asked]);
    const questions = store.listQuestions(run.id);
    expect(questions).toMatchObject([{ stepId: implement[0]!.id, question: "Use sqlite or files?", reply: null }]);
    expect(backlog.comments.at(-1)).toEqual({
      taskId: "TASK-31",
      text: `executor: factory\nrun: ${run.id}\nquestion: Use sqlite or files?`,
      author: "factory",
    });
    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);
    expect(backlog.notes).toHaveLength(0);
  });

  it("has the run awaiting-human and replyable before the question comment is written", async () => {
    const run = queue("TASK-60");
    const seen: Array<{ state: string; open: number }> = [];
    const original = backlog.addComment.bind(backlog);
    backlog.addComment = async (taskId, text, author) => {
      const current = store.getRun(run.id)!;
      if (text.includes("question")) seen.push({ state: current.state, open: replyableQuestions(store, current).length });
      return original(taskId, text, author);
    };
    await engine(askingRunner("Which db?")).processNext();
    expect(seen).toEqual([{ state: RUN_STATE.awaitingHuman, open: 1 }]);
  });

  it("stays awaiting-human and replyable when the question comment fails", async () => {
    const run = queue("TASK-61");
    const original = backlog.addComment.bind(backlog);
    backlog.addComment = async (taskId, text, author) => {
      if (text.includes("question")) throw new Error("comment failed");
      return original(taskId, text, author);
    };
    const finished = await engine(askingRunner("Which db?")).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(replyableQuestions(store, finished!)).toHaveLength(1);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
  });

  it("replyableQuestions is empty unless the run waits and the latest implement step is asked", async () => {
    const run = await askedRun("TASK-62", "Q?");
    expect(replyableQuestions(store, store.getRun(run.id)!)).toHaveLength(1);
    expect(replyableQuestions(store, { id: run.id, state: RUN_STATE.blocked })).toEqual([]);
    const step = store.listSteps(run.id).find((s) => s.role === "implement")!;
    store.updateStep(step.id, { state: STEP_STATE.failed });
    expect(replyableQuestions(store, store.getRun(run.id)!)).toEqual([]);
  });

  it("stores several questions from one turn on the same step and lists them in one comment", async () => {
    const run = await askedRun("TASK-32", "First?", "Second?");
    const questions = store.listQuestions(run.id);
    expect(questions.map((q) => q.question)).toEqual(["First?", "Second?"]);
    expect(new Set(questions.map((q) => q.stepId)).size).toBe(1);
    expect(backlog.comments.at(-1)!.text).toBe(`executor: factory\nrun: ${run.id}\nquestions:\n1. First?\n2. Second?`);
  });

  it("blocks a session that asked and then hit a limit, keeping the question", async () => {
    const run = queue("TASK-33");
    const runner = new FakeRunner(async (input) => {
      await askOperator(input, "Which API?");
      return okResult({ exitSubtype: "factory_wall_clock", limitHit: "wall_clock", isError: true });
    });
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(store.listQuestions(run.id).map((q) => q.question)).toEqual(["Which API?"]);
    expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.failed);
  });

  describe("abort and structured output after asking", () => {
    it("keeps the question when the engine is stopped mid-session, then waits for the reply on restart", async () => {
      const run = queue("TASK-50");
      let asked: () => void = () => {};
      const askedSignal = new Promise<void>((r) => (asked = r));
      const first = new FakeRunner(
        (input) =>
          new Promise<SessionResult>((resolve) => {
            void askOperator(input, "Which API?").then(asked);
            input.signal!.addEventListener("abort", () =>
              resolve(okResult({ sessionId: "sess-ask", exitSubtype: "factory_aborted", isError: true, error: "aborted" })),
            );
          }),
      );
      const eng = engine(first);
      eng.start();
      await askedSignal;
      await eng.stop();
      expect(store.listQuestions(run.id).map((q) => q.question)).toEqual(["Which API?"]);
      expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.interrupted);
      expect(backlog.comments.filter((c) => c.text.includes("question"))).toHaveLength(0);

      const second = new FakeRunner();
      const restarted = engine(second);
      await restarted.processNext();
      expect(second.inputs).toHaveLength(0);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
      expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.asked);
      expect(backlog.comments.filter((c) => c.text.includes("question: Which API?"))).toHaveLength(1);

      await restarted.processNext();
      expect(backlog.comments.filter((c) => c.text.includes("question: Which API?"))).toHaveLength(1);

      await restarted.reply(run.id, "The v2 API.");
      restarted.start();
      await restarted.idle();
      expect(second.inputs).toHaveLength(1);
      expect(second.inputs[0]!.resumeSessionId).toBe("sess-ask");
      expect(second.inputs[0]!.prompt).toContain("The v2 API.");
    });

    it("treats exhausted structured-output retries after asking as asked", async () => {
      const run = queue("TASK-51");
      const runner = new FakeRunner(async (input) => {
        await askOperator(input, "Which API?");
        return okResult({ exitSubtype: "error_max_structured_output_retries", isError: true, error: "no summary" });
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.asked);
      expect(store.openQuestions(run.id)).toHaveLength(1);
    });

    it("treats an invalid structured summary after asking as asked", async () => {
      const run = queue("TASK-52");
      const runner = new FakeRunner(async (input) => {
        await askOperator(input, "Which API?");
        return okResult({ output: { ok: false, kind: "invalid", message: "bad summary" } as never });
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(store.listSteps(run.id).find((s) => s.role === "implement")!.state).toBe(STEP_STATE.asked);
    });

    it("still blocks on a turn or budget limit after asking", async () => {
      for (const [i, exitSubtype] of ["error_max_turns", "error_max_budget_usd"].entries()) {
        const run = queue(`TASK-5${i + 6}`);
        const runner = new FakeRunner(async (input) => {
          await askOperator(input, "Which API?");
          return okResult({ exitSubtype, isError: true });
        });
        const finished = await engine(runner).processNext();
        expect(finished!.id).toBe(run.id);
        expect(finished!.state).toBe(RUN_STATE.blocked);
      }
    });

    it("puts the question text in the blocked comment when a limit follows the question", async () => {
      const run = queue("TASK-53");
      const runner = new FakeRunner(async (input) => {
        await askOperator(input, "Which API?");
        return okResult({ exitSubtype: "factory_wall_clock", limitHit: "wall_clock", isError: true });
      });
      await engine(runner).processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.blocked);
      expect(backlog.comments.at(-1)!.text).toContain("1. Which API?");
    });
  });

  describe("reply", () => {
    const codeOf = async (promise: Promise<unknown>) => {
      const err = await promise.then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ReplyError);
      return (err as ReplyError).code;
    };

    it("refuses with a typed code", async () => {
      const eng = engine(new FakeRunner());
      expect(await codeOf(eng.reply(9999, "x"))).toBe("not-found");

      const waiting = await askedRun("TASK-34", "Q?");
      expect(await codeOf(eng.reply(waiting.id, "   "))).toBe("empty-reply");

      const finished = queue("TASK-35");
      await eng.processNext();
      expect(store.getRun(finished.id)!.state).toBe(RUN_STATE.awaitingHuman);
      expect(await codeOf(eng.reply(finished.id, "hello"))).toBe("no-open-question");

      const queued = queue("TASK-36");
      expect(await codeOf(eng.reply(queued.id, "hello"))).toBe("not-waiting");
    });

    it("refuses a reply when the open questions sit on a step that is not asked", async () => {
      const run = await askedRun("TASK-54", "Q?");
      const step = store.listSteps(run.id).find((s) => s.role === "implement")!;
      store.updateStep(step.id, { state: STEP_STATE.failed });
      expect(await codeOf(engine(new FakeRunner()).reply(run.id, "hello"))).toBe("no-open-question");
      expect(store.openQuestions(run.id)).toHaveLength(1);
    });

    it("refuses a reply once the engine is stopping", async () => {
      const run = await askedRun("TASK-55", "Q?");
      const eng = engine(new FakeRunner());
      await eng.stop();
      expect(await codeOf(eng.reply(run.id, "hello"))).toBe("stopping");
      expect(store.openQuestions(run.id)).toHaveLength(1);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("answers the questions, comments the reply and resumes the asking session", async () => {
      const run = await askedRun("TASK-37", "Q1?", "Q2?");
      backlog.comments = [];
      backlog.statuses = [];

      const runner = new FakeRunner();
      const eng = engine(runner);
      await eng.reply(run.id, "Use files.");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.implement);
      expect(store.openQuestions(run.id)).toHaveLength(0);
      expect(store.listQuestions(run.id).every((q) => q.reply === "Use files." && q.repliedAt !== null)).toBe(true);
      expect(backlog.comments).toEqual([
        { taskId: "TASK-37", text: `executor: factory\nrun: ${run.id}\nreply: Use files.`, author: "factory" },
      ]);

      eng.start();
      await eng.idle();
      expect(runner.inputs).toHaveLength(1);
      expect(runner.inputs[0]!.resumeSessionId).toBe("sess-ask");
      expect(runner.inputs[0]!.prompt).toBe("The operator replied to your question:\n\nUse files.");
      expect(Object.keys(runner.inputs[0]!.mcpServers ?? {})).toEqual([OPERATOR_QUESTION_SERVER]);
      expect(runner.inputs[0]!.outputSchema).toBeDefined();
      expect(runner.inputs[0]!.preToolUseHooks).toHaveLength(1);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
      expect(store.listSteps(run.id).filter((s) => s.role === "implement").map((s) => s.state)).toEqual([
        STEP_STATE.asked,
        STEP_STATE.done,
      ]);
      expect(backlog.statuses).toEqual([{ taskId: "TASK-37", status: TEST_STATUSES.review }]);
    });

    it("writes no notes for an asked step and no plan field after the reply resumes the session", async () => {
      const run = await askedRun("TASK-70", "Which API?");
      expect(backlog.plans).toEqual([]);
      expect(backlog.notes).toEqual([]);

      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-ask",
          output: { ok: true, value: { changed: "c", verified: "v", left: "", evidence: "" } },
        }),
      );
      const eng = engine(runner);
      await eng.reply(run.id, "Use v2.");
      eng.start();
      await eng.idle();
      expect(backlog.plans).toEqual([]);
      expect(backlog.notes).toHaveLength(3);
    });

    it("does not rerun anything while a question is unanswered", async () => {
      const run = await askedRun("TASK-38", "Q?");
      store.updateRun(run.id, { state: RUN_STATE.implement });
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      expect(runner.inputs).toHaveLength(0);
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("logs a failed reply comment instead of throwing", async () => {
      const run = await askedRun("TASK-39", "Q?");
      backlog.failComment = true;
      await engine(new FakeRunner()).reply(run.id, "ok");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.implement);
    });

    it("repeats the reply when the step after it was interrupted", async () => {
      const run = await askedRun("TASK-40", "Q?");
      await engine(new FakeRunner()).reply(run.id, "Go with A.");
      store.createStep({ runId: run.id, role: "implement", state: STEP_STATE.interrupted });

      const runner = new FakeRunner();
      await engine(runner).processNext();
      expect(runner.inputs[0]!.resumeSessionId).toBe("sess-ask");
      expect(runner.inputs[0]!.prompt).toContain(INTERRUPTED_NOTE);
      expect(runner.inputs[0]!.prompt).toContain("The operator replied to your question:\n\nGo with A.");
    });

    it("counts only interrupted steps since the last asked step toward the attempt cap", async () => {
      const run = await askedRun("TASK-41", "Q?");
      await engine(new FakeRunner()).reply(run.id, "Go.");
      for (let i = 0; i < MAX_STEP_ATTEMPTS - 1; i++) {
        store.createStep({ runId: run.id, role: "implement", state: STEP_STATE.interrupted });
      }
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      expect(runner.inputs).toHaveLength(1);
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);

      const blocked = await askedRun("TASK-42", "Q?");
      await engine(new FakeRunner()).reply(blocked.id, "Go.");
      for (let i = 0; i < MAX_STEP_ATTEMPTS; i++) {
        store.createStep({ runId: blocked.id, role: "implement", state: STEP_STATE.interrupted });
      }
      const none = new FakeRunner();
      expect((await engine(none).processNext())!.state).toBe(RUN_STATE.blocked);
      expect(none.inputs).toHaveLength(0);
    });
  });
});

describe("evidence step", () => {
  const WRITE_UP = "# What I verified\n\nEverything, twice.";
  const reportWith = (overrides: Record<string, unknown> = {}) => ({
    writeUp: WRITE_UP,
    driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [],
    criteria: [
      { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "ran the suite" },
      { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["docs.txt"], note: "docs read" },
    ],
    checks: [{ name: "lint", status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "clean" }],
    ...overrides,
  });

  /** An implement session that saves files in the evidence folder, commits, and leaves a verify step with this report behind. */
  const sessionWith =
    (report: unknown, files: Record<string, string> = { "tests/out.log": "all green\n", "docs.txt": "docs\n" }, extra?: (evidenceDir: string, cwd: string) => Promise<void>) =>
    async (input: SessionRunInput) => {
      const runId = store.getStep(input.stepId)!.runId;
      const dir = evidenceOutputDir(home, runId);
      await mkdir(dir, { recursive: true });
      for (const [name, text] of Object.entries(files)) {
        await mkdir(dirname(join(dir, name)), { recursive: true });
        await writeFile(join(dir, name), text);
      }
      await gitIn(input.cwd, "commit", "-q", "--allow-empty", "-m", "work done");
      if (report !== undefined) store.saveStepOutput(store.createStep({ runId, role: "verify", state: STEP_STATE.done }).id, report);
      await extra?.(dir, input.cwd);
      return okResult();
    };

  const evidenceDirOf = (run: Run) => evidenceOutputDir(home, run.id);
  const evidenceNote = () => backlog.notes.find((n) => n.text.startsWith("Evidence for run"))!.text;

  it("writes evidence.md with the write-up, artifact links and captured files, and leaves cited artifacts untouched", async () => {
    const run = queue("TASK-80");
    const finished = await engine(new FakeRunner(sessionWith(reportWith())), { worktree: { setup: ["echo setup-ran"] } }).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);

    const dir = evidenceDirOf(run);
    const md = await readFile(join(dir, "evidence.md"), "utf8");
    expect(md).toContain("# TASK-80: Title TASK-80");
    expect(md).toContain(`Run ${run.id} · `);
    expect(md).toContain("branch `factory/TASK-80-r1`");
    expect(md).toContain(`- Base commit: ${finished!.baseSha}`);
    expect(md).toContain("work done");
    expect(md).toContain(WRITE_UP);
    expect(md).toContain("[tests/out.log](tests/out.log)");
    expect(md).toContain("[factory/git-log.txt](factory/git-log.txt)");
    expect(md).toContain("[factory/prepare/01-setup.log](factory/prepare/01-setup.log)");
    expect(md).toContain("| implement | done |");
    expect(await readFile(join(dir, "tests", "out.log"), "utf8")).toBe("all green\n");

    expect((await readdir(join(dir, "factory"))).sort()).toEqual(["diffstat.txt", "git-log.txt", "git-status.txt", "prepare"]);
    expect(await readFile(join(dir, "factory", "git-log.txt"), "utf8")).toContain("work done");
    expect(await readFile(join(dir, "factory", "diffstat.txt"), "utf8")).toBe("");
    expect(await readFile(join(dir, "factory", "prepare", "01-setup.log"), "utf8")).toContain("setup-ran");
  });

  it("stores a result per criterion, DoD item and check, each linked to its artifacts", async () => {
    const run = queue("TASK-81");
    await engine(new FakeRunner(sessionWith(reportWith()))).processNext();
    expect(store.listEvidenceResults(run.id)).toMatchObject([
      { kind: "ac", number: 1, text: "It works", result: "pass", artifacts: ["tests/out.log"], note: expect.stringContaining("ran the suite") },
      { kind: "dod", number: 1, text: "Docs updated", result: "pass", artifacts: ["docs.txt"], note: expect.stringContaining("docs read") },
      { kind: "check", number: null, name: "lint", result: "pass", artifacts: ["tests/out.log"], note: expect.stringContaining("clean") },
    ]);
  });

  it("turns a pass that cites a missing file into a fail with the reason", async () => {
    const run = queue("TASK-82");
    const report = reportWith({ criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["nope.log"], note: "claimed" }] });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const ac = store.listEvidenceResults(run.id).find((r) => r.kind === "ac")!;
    expect(ac).toMatchObject({ result: "fail", artifacts: [] });
    expect(ac.note).toContain('artifact "nope.log" dropped: the file does not exist');
    expect(ac.note).toContain("cites no valid artifact");
  });

  it("turns a pass that cites no artifact into a fail", async () => {
    const run = queue("TASK-83");
    const report = reportWith({ criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: [], note: "trust me" }] });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    expect(store.listEvidenceResults(run.id).find((r) => r.kind === "ac")).toMatchObject({ result: "fail" });
  });

  describe("diff hunks as proof", () => {
    const commitDoc = async (_evidenceDir: string, cwd: string) => {
      await mkdir(join(cwd, "docs"), { recursive: true });
      await writeFile(join(cwd, "docs", "guide.md"), "one\ntwo\nthree\nfour\n");
      await gitIn(cwd, "add", "docs/guide.md");
      await gitIn(cwd, "commit", "-q", "-m", "add guide");
    };
    const docsReport = (hunk: { path: string; startLine: number; endLine: number }, extra: Record<string, unknown> = {}) =>
      reportWith({
        criteria: [
          { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "ran" },
          { kind: "dod", number: 1, status: "pass", method: "read", proof: "+two", artifacts: [], diffHunks: [hunk], note: "docs read", ...extra },
        ],
      });

    it("accepts a cited hunk that the run's diff contains as proof for a pass with no artifact", async () => {
      const run = queue("TASK-HUNK1");
      await engine(new FakeRunner(sessionWith(docsReport({ path: "docs/guide.md", startLine: 2, endLine: 3 }), undefined, commitDoc))).processNext();
      const dod = store.listEvidenceResults(run.id).find((r) => r.kind === "dod")!;
      expect(dod).toMatchObject({ result: "pass", artifacts: [] });
      expect(dod.note).toContain("diff hunk accepted: docs/guide.md:2-3");
      expect(dod.note).toContain("method: read");
      expect(dod.note).toContain('proof: "+two"');
    });

    it.each([
      ["lines the diff did not change", { path: "docs/guide.md", startLine: 40, endLine: 50 }, "no changed lines"],
      ["a file the diff does not have", { path: "docs/nope.md", startLine: 1, endLine: 2 }, "does not exist"],
      ["a path that leaves the repo", { path: "../outside.md", startLine: 1, endLine: 2 }, "not a plain path"],
    ])("fails a pass that cites a hunk for %s", async (_label, hunk, reason) => {
      const run = queue("TASK-HUNK2");
      await engine(new FakeRunner(sessionWith(docsReport(hunk), undefined, commitDoc))).processNext();
      const dod = store.listEvidenceResults(run.id).find((r) => r.kind === "dod")!;
      expect(dod.result).toBe("fail");
      expect(dod.note).toContain("dropped");
      expect(dod.note).toContain(reason);
      expect(dod.note).toContain("cites no valid artifact or diff hunk");
    });

    it("stores a qualified pass as a pass and keeps its status and qualifier in the note", async () => {
      const run = queue("TASK-HUNK3");
      const report = docsReport({ path: "docs/guide.md", startLine: 1, endLine: 1 }, { status: "qualified pass", qualifier: "not observed in the real app" });
      await engine(new FakeRunner(sessionWith(report, undefined, commitDoc))).processNext();
      const dod = store.listEvidenceResults(run.id).find((r) => r.kind === "dod")!;
      expect(dod.result).toBe("pass");
      expect(dod.note).toContain("status: qualified pass (not observed in the real app)");
    });

    it.each(["fail", "not met", "not reported", "flaky", "reason wrong"])("stores status %s as a fail even with valid proof", async (status) => {
      const run = queue("TASK-HUNK4");
      const report = docsReport({ path: "docs/guide.md", startLine: 1, endLine: 4 }, { status });
      await engine(new FakeRunner(sessionWith(report, undefined, commitDoc))).processNext();
      const dod = store.listEvidenceResults(run.id).find((r) => r.kind === "dod")!;
      expect(dod.result).toBe("fail");
      if (status !== "fail") expect(dod.note).toContain(`status: ${status}`);
    });

    it("stores not applicable as a pass without proof", async () => {
      const run = queue("TASK-HUNK5");
      const report = reportWith({
        criteria: [
          { kind: "ac", number: 1, status: "not applicable", method: "none", proof: "", artifacts: [], note: "no UI" },
          { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["docs.txt"], note: "ok" },
        ],
      });
      await engine(new FakeRunner(sessionWith(report))).processNext();
      expect(store.listEvidenceResults(run.id).find((r) => r.kind === "ac")).toMatchObject({ result: "pass" });
    });
  });

  const storedLines = (runId: number) => {
    const run = store.getRun(runId)!;
    return store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .filter((e) => e.kind === ENGINE_EVENT.checkAfterMerge && (e.payload as { runId?: number }).runId === runId)
      .map((e) => e.payload as { round: number; lines: { requirements: string[]; check: string }[] });
  };

  it("stores the Check after merge lines of a requirement flagged for after merge", async () => {
    const run = queue("TASK-LATER");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "ran", checkAfterMerge: "see the next real implement step" },
        { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["docs.txt"], note: "docs read" },
      ],
    });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const stored = storedLines(run.id);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.lines).toHaveLength(1);
    expect(stored[0]!.lines[0]!.check).toBe("see the next real implement step");
    expect(stored[0]!.lines[0]!.requirements).toHaveLength(1);
  });

  it("stores an empty list of Check after merge lines when nothing is flagged", async () => {
    const run = queue("TASK-NOLATER");
    await engine(new FakeRunner(sessionWith(reportWith()))).processNext();
    expect(storedLines(run.id).map((e) => e.lines)).toEqual([[]]);
  });

  it("writes the walkthrough and the agent's decisions into evidence.md, showing a missing frame as Not observed", async () => {
    const run = queue("TASK-WALK");
    const report = reportWith({
      walkthrough: [
        {
          scenario: "Open the board",
          spec: "The board lists tasks",
          steps: [
            { step: "Open it", frame: "shots/board.txt", caption: "the board" },
            { step: "Reload it", frame: "shots/gone.png", caption: "the board after reload" },
            { step: "Break it", caption: "", notObserved: "the error banner" },
          ],
        },
      ],
      decisions: [
        { severity: "yellow", text: "Kept the old format", requirement: "AC 1: schema" },
        { severity: "green", text: "Renamed a helper" },
      ],
    });
    await engine(new FakeRunner(sessionWith(report, { "tests/out.log": "ok\n", "docs.txt": "d\n", "shots/board.txt": "frame\n" }))).processNext();
    const md = await readFile(join(evidenceDirOf(store.getRun(run.id)!), "evidence.md"), "utf8");
    expect(md).toContain("## Walkthrough");
    expect(md).toContain("### Open the board");
    expect(md).toContain("| Open it | [shots/board.txt](shots/board.txt) | the board |");
    expect(md).toContain('**Not observed**: the board after reload (frame "shots/gone.png" dropped: the file does not exist)');
    expect(md).toContain("**Not observed**: the error banner");
    expect(md).toContain("## Decisions the agent made");
    expect(md).toContain("- 🟡 **Kept the old format** · AC 1: schema");
    expect(md).toContain("- 🟢 **Renamed a helper** · Not asked for.");
  });

  it("keeps a fail a fail and drops only the invalid artifact of a pass that also cites a valid one", async () => {
    const run = queue("TASK-84");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, status: "fail", method: "test", proof: "", artifacts: ["tests/out.log", "gone.log"], note: "broke" },
        { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["gone.log", "docs.txt"], note: "ok" },
      ],
    });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const results = store.listEvidenceResults(run.id);
    expect(results.find((r) => r.kind === "ac")).toMatchObject({ result: "fail", artifacts: ["tests/out.log"] });
    expect(results.find((r) => r.kind === "dod")).toMatchObject({ result: "pass", artifacts: ["docs.txt"] });
  });

  it("stores an omitted criterion and DoD item as fail with 'no result reported', with the task's current text", async () => {
    const run = queue("TASK-85");
    const report = reportWith({ criteria: [], checks: [] });
    await engine(
      new FakeRunner(
        sessionWith(report, {}, async () => {
          backlog.acceptanceCriteria = [{ index: 1, text: "It works, reworded", checked: false }];
        }),
      ),
    ).processNext();
    expect(store.listEvidenceResults(run.id)).toMatchObject([
      { kind: "ac", number: 1, text: "It works, reworded", result: "fail", note: "no result reported" },
      { kind: "dod", number: 1, text: "Docs updated", result: "fail", note: "no result reported" },
    ]);
  });

  it("stores every item as 'no result reported' when the report leaves everything out", async () => {
    const run = queue("TASK-86");
    await engine(new FakeRunner()).processNext();
    expect(judgedOf(run.id).map((r) => [r.kind, r.result, r.note])).toEqual([
      ["ac", "fail", "no result reported"],
      ["dod", "fail", "no result reported"],
    ]);
    expect(store.listEvidenceResults(run.id)).toEqual([]);
    const md = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
    expect(md).not.toContain("Verify has not run");
    expect(evidenceNote()).toContain("0 pass, 2 fail");
    expect(evidenceNote()).not.toContain("Verify has not run");
  });

  it("handles a task with no acceptance criteria and no definition of done", async () => {
    const run = queue("TASK-87");
    backlog.acceptanceCriteria = [];
    backlog.definitionOfDone = [];
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(store.listEvidenceResults(run.id)).toEqual([]);
    expect(evidenceNote()).toContain("0 pass, 0 fail");
  });

  it("refuses artifacts that escape the evidence folder: dot-dot, absolute, home and a symlink out", async () => {
    const run = queue("TASK-88");
    const outside = await mkdtemp(join(tmpdir(), "factory-outside-"));
    await writeFile(join(outside, "secret.txt"), "secret");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["../../../state.db"], note: "" },
        { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["/etc/passwd", "~/x", "link/secret.txt", "linkfile.txt"], note: "" },
      ],
      checks: [],
    });
    try {
      await engine(
        new FakeRunner(
          sessionWith(report, {}, async (dir) => {
            await symlink(outside, join(dir, "link"));
            await symlink(join(outside, "secret.txt"), join(dir, "linkfile.txt"));
          }),
        ),
      ).processNext();
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
    const results = store.listEvidenceResults(run.id);
    for (const r of results) expect(r).toMatchObject({ result: "fail", artifacts: [] });
    const dod = results.find((r) => r.kind === "dod")!;
    expect(dod.note).toContain('artifact "/etc/passwd" dropped: the path is not relative');
    expect(dod.note).toContain('artifact "~/x" dropped: the path is not relative');
    expect(dod.note).toContain('artifact "link/secret.txt" dropped: the path leaves the evidence folder');
    expect(dod.note).toContain('artifact "linkfile.txt" dropped: the path leaves the evidence folder');
    expect(results.find((r) => r.kind === "ac")!.note).toContain("the path leaves the evidence folder");
  });

  it("keeps a report entry that names an item the task does not have, as a fail-able result", async () => {
    const run = queue("TASK-89");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "" },
        { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["docs.txt"], note: "" },
        { kind: "ac", number: 7, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "extra" },
      ],
      checks: [],
    });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    expect(store.listEvidenceResults(run.id).at(-1)).toMatchObject({ kind: "ac", number: 7, text: "(no such item in the task)", result: "fail", artifacts: [], note: "the task has no such item (the report claimed pass: extra)" });
  });

  it("ignores a stored report that is not valid and logs it", async () => {
    const run = queue("TASK-90");
    const logged: string[] = [];
    await engine(new FakeRunner(sessionWith({ nonsense: true })), {}, undefined, (m) => logged.push(m)).processNext();
    expect(store.listEvidenceResults(run.id).every((r) => r.note === "no result reported")).toBe(true);
    expect(logged.some((m) => m.includes("verify report") && m.includes("not valid"))).toBe(true);
  });

  it("appends a summary with counts, failing items and the run page link, and no absolute or home paths", async () => {
    const run = queue("TASK-91");
    const report = reportWith({
      criteria: [{ kind: "ac", number: 1, status: "fail", method: "test", proof: "", artifacts: ["tests/out.log"], note: `broke in ${home}` }],
      checks: [{ name: "lint", status: "fail", method: "test", proof: "", artifacts: [], note: "x" }],
    });
    const finished = await engine(new FakeRunner(sessionWith(report))).processNext();
    const text = evidenceNote();
    expect(text).toBe(
      [
        `Evidence for run ${run.id}: 0 pass, 3 fail`,
        'Failing: AC 1, DoD 1, check 1',
        `Run page: http://127.0.0.1:${TEST_WEB_PORT}/p/proj/t/TASK-91?run=${run.id}`,
      ].join("\n"),
    );
    for (const forbidden of [home, finished!.worktreePath!, repo, "~/", "/Users/", "/home/"]) expect(text).not.toContain(forbidden);
  });

  it("logs a failed notes write and still hands the task to review", async () => {
    queue("TASK-92");
    const logged: string[] = [];
    const original = backlog.appendNotes.bind(backlog);
    backlog.appendNotes = async (taskId: string, text: string) => {
      if (text.startsWith("Evidence for run")) throw new Error("notes locked");
      return original(taskId, text);
    };
    const finished = await engine(new FakeRunner(), {}, undefined, (m) => logged.push(m)).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(backlog.statuses.at(-1)!.status).toBe(TEST_STATUSES.review);
    expect(logged.some((m) => m.includes("could not append the evidence summary"))).toBe(true);
  });

  it("owns the hand-off to review: the status changes while the run is in the evidence state, after implement is done", async () => {
    const run = queue("TASK-93");
    const seen: Array<{ status: string; runState: string; implementDone: boolean; evidenceRunning: boolean }> = [];
    const original = backlog.setStatus.bind(backlog);
    backlog.setStatus = async (taskId: string, status: string) => {
      const steps = store.listSteps(run.id);
      seen.push({
        status,
        runState: store.getRun(run.id)!.state,
        implementDone: steps.some((s) => s.role === "implement" && s.state === STEP_STATE.done),
        evidenceRunning: steps.some((s) => s.role === "evidence" && s.state === STEP_STATE.running),
      });
      return original(taskId, status);
    };
    await engine(new FakeRunner()).processNext();
    expect(seen.at(-1)).toEqual({ status: TEST_STATUSES.review, runState: RUN_STATE.evidence, implementDone: true, evidenceRunning: true });
  });

  it("reaches evidence when the implement summary is missing", async () => {
    const run = queue("TASK-94");
    const finished = await engine(
      new FakeRunner(() => okResult({ output: { ok: false, kind: "missing", message: "no structured output" } })),
    ).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(store.listSteps(run.id).at(-1)).toMatchObject({ role: "evidence", state: STEP_STATE.done });
    expect(existsSync(join(evidenceDirOf(run), "evidence.md"))).toBe(true);
  });

  it("never runs evidence for an implement step that asked a question", async () => {
    const run = await askedRun("TASK-95", "Which one?");
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(store.listSteps(run.id).some((s) => s.role === "evidence")).toBe(false);
    expect(store.listEvidenceResults(run.id)).toEqual([]);
    expect(backlog.statuses.some((s) => s.status === TEST_STATUSES.review)).toBe(false);
    expect(backlog.notes.some((n) => n.text.startsWith("Evidence for run"))).toBe(false);
  });

  it("blocks the run and leaves the task active when the evidence folder is a symlink", async () => {
    const run = queueApproved("TASK-96");
    const outside = await mkdtemp(join(tmpdir(), "factory-outside-"));
    try {
      const finished = await engine(
        new FakeRunner(async (input) => {
          const dir = evidenceDirOf(run);
          await rm(dir, { recursive: true, force: true });
          await symlink(outside, dir);
          return okResult();
        }),
      ).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(store.listSteps(run.id).at(-1)).toMatchObject({ role: "evidence", state: STEP_STATE.failed });
      expect(backlog.comments.at(-1)!.text).toContain("blocked: evidence");
      expect(backlog.comments.at(-1)!.text).toContain("symlink");
      expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);
      expect(await readdir(outside)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("removes a symlink planted at the capture folder or evidence.md instead of writing through it", async () => {
    const run = queue("TASK-97");
    const outside = await mkdtemp(join(tmpdir(), "factory-outside-"));
    try {
      await engine(
        new FakeRunner(
          sessionWith(undefined, {}, async (dir) => {
            await symlink(outside, join(dir, "factory"));
            await symlink(join(outside, "evidence-copy.md"), join(dir, "evidence.md"));
          }),
        ),
      ).processNext();
      expect(await readdir(outside)).toEqual([]);
      expect((await lstat(join(evidenceDirOf(run), "factory"))).isDirectory()).toBe(true);
      expect((await lstat(join(evidenceDirOf(run), "evidence.md"))).isFile()).toBe(true);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("reruns an interrupted evidence step and replaces the rows instead of duplicating them", async () => {
    const run = queue("TASK-98");
    const first = await engine(new FakeRunner(sessionWith(reportWith()))).processNext();
    expect(first!.state).toBe(RUN_STATE.awaitingHuman);
    const before = store.listEvidenceResults(run.id).map(({ id: _id, ...rest }) => rest);
    const mdBefore = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");

    // As if factoryd stopped while the evidence step was running.
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    store.updateStep(store.listSteps(run.id).find((s) => s.role === "evidence")!.id, { state: STEP_STATE.running });
    const runner = new FakeRunner();
    const second = await engine(runner).processNext();

    expect(second!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(0);
    expect(store.listEvidenceResults(run.id).map(({ id: _id, ...rest }) => rest)).toEqual(before);
    expect(store.listSteps(run.id).filter((s) => s.role === "evidence").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    const mdAfter = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
    expect(mdAfter.replace(/\| evidence \|.*\n/g, "")).toBe(mdBefore.replace(/\| evidence \|.*\n/g, ""));
  });

  it("moves a run whose evidence step already finished to awaiting-human without redoing it", async () => {
    const run = queue("TASK-99");
    await engine(new FakeRunner()).processNext();
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    backlog.statuses = [];
    backlog.notes = [];
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(backlog.statuses).toEqual([]);
    expect(backlog.notes).toEqual([]);
    expect(store.listSteps(run.id).filter((s) => s.role === "evidence")).toHaveLength(1);
  });

  describe("a rerun after an interruption", () => {
    type Point = "after capture" | "after rows" | "after notes" | "after status";
    /** Makes the evidence step throw once at the given point, then behave normally. */
    const failOnce = (point: Point) => {
      let armed = true;
      const fail = () => {
        if (!armed) return;
        armed = false;
        throw new Error(`interrupted ${point}`);
      };
      const originalRows = store.replaceEvidenceResults.bind(store);
      const originalStatus = backlog.setStatus.bind(backlog);
      if (point === "after capture") {
        store.replaceEvidenceResults = (runId, rows) => {
          fail();
          originalRows(runId, rows);
        };
      } else if (point === "after rows") {
        store.replaceEvidenceResults = (runId, rows) => {
          originalRows(runId, rows);
          fail();
        };
      } else if (point === "after notes") {
        backlog.setStatus = async (taskId, status) => {
          if (status === TEST_STATUSES.review) fail();
          return originalStatus(taskId, status);
        };
      } else {
        backlog.setStatus = async (taskId, status) => {
          const result = await originalStatus(taskId, status);
          if (status === TEST_STATUSES.review) fail();
          return result;
        };
      }
    };

    it.each<Point>(["after capture", "after rows", "after notes", "after status"])(
      "appends one summary and produces the same rows and evidence.md when interrupted %s",
      async (point) => {
        const run = queue("TASK-110");
        const cleanRun = new FakeRunner(sessionWith(reportWith()));
        failOnce(point);
        expect((await engine(cleanRun).processNext())!.state).toBe(RUN_STATE.blocked);

        store.updateRun(run.id, { state: RUN_STATE.evidence });
        const finished = await engine(new FakeRunner()).processNext();

        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(backlog.notes.filter((n) => n.text.startsWith("Evidence for run"))).toHaveLength(1);
        expect(store.listEvidenceResults(run.id).map((r) => [r.kind, r.number, r.name, r.result])).toEqual([
          ["ac", 1, null, "pass"],
          ["dod", 1, null, "pass"],
          ["check", null, "lint", "pass"],
        ]);
        const md = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
        expect(md.match(/^## Results$/gm)).toHaveLength(1);
        expect(md).toContain("[tests/out.log](tests/out.log)");
        expect(backlog.statuses.at(-1)!.status).toBe(TEST_STATUSES.review);
      },
    );
  });

  it("lists a failing check by position in the notes, whatever name the agent gave it, and keeps the name on one table row", async () => {
    const run = queue("TASK-111");
    const name = "/Users/x/secret\n# injected heading";
    const report = reportWith({ checks: [{ name, status: "fail", method: "test", proof: "", artifacts: [], note: "n" }] });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const text = evidenceNote();
    expect(text).toContain("check 1");
    expect(text).not.toContain("/Users/x");
    expect(text).not.toContain("injected");
    const md = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
    const named = md.split("\n").filter((l) => l.includes("/Users/x"));
    expect(named.length).toBeGreaterThan(0);
    for (const line of named) expect(line).toContain("/Users/x/secret # injected heading");
    expect(named.some((l) => l.startsWith("| check"))).toBe(true);
    expect(md).not.toMatch(/^# injected heading/m);
  });

  it("counts a report entry for an item the task does not have as a fail", async () => {
    const run = queue("TASK-112");
    const report = reportWith({
      criteria: [...reportWith().criteria, { kind: "ac", number: 9, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "" }],
    });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    expect(store.listEvidenceResults(run.id).filter((r) => r.result === "fail")).toHaveLength(1);
    expect(evidenceNote()).toContain("Failing: AC 9");
    expect(evidenceNote()).toContain("3 pass, 1 fail");
  });

  it("numbers items as the task does: its own index, skipping empty items", async () => {
    const run = queue("TASK-113");
    backlog.acceptanceCriteria = [
      { index: 1, text: "first", checked: false },
      { index: 2, text: "", checked: false },
      { index: 4, text: "fourth", checked: false },
    ];
    backlog.definitionOfDone = [
      { index: undefined as never, text: "", checked: false },
      { index: undefined as never, text: "second by position", checked: false },
    ];
    const report = reportWith({
      criteria: [{ kind: "ac", number: 4, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "" }],
      checks: [],
    });
    const runner = new FakeRunner(sessionWith(report));
    await engine(runner).processNext();
    expect(runner.inputs[0]!.prompt).toContain("## Acceptance criteria\n1. first\n4. fourth");
    expect(runner.inputs[0]!.prompt).toContain("## Definition of done\n2. second by position");
    expect(store.listEvidenceResults(run.id).map((r) => [r.kind, r.number, r.text, r.result])).toEqual([
      ["ac", 1, "first", "fail"],
      ["ac", 4, "fourth", "pass"],
      ["dod", 2, "second by position", "fail"],
    ]);
  });

  it("takes the report only from a finished verify step", async () => {
    const run = queue("TASK-114");
    const runner = new FakeRunner((input) => {
      const step = store.createStep({ runId: store.getStep(input.stepId)!.runId, role: "verify", state: STEP_STATE.failed });
      store.saveStepOutput(step.id, reportWith());
      return okResult();
    });
    await engine(runner).processNext();
    // The failed step's passing report is ignored; the finished verify session's empty report is the one used.
    expect(store.listEvidenceResults(run.id).every((r) => r.note === "no result reported")).toBe(true);
  });

  it("refuses factory's own files as artifacts, so a rerun cannot flip a verdict", async () => {
    const run = queue("TASK-115");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["factory/git-log.txt"], note: "" },
        { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["evidence.md"], note: "" },
      ],
      checks: [],
    });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const results = store.listEvidenceResults(run.id);
    for (const r of results) {
      expect(r).toMatchObject({ result: "fail", artifacts: [] });
      expect(r.note).toContain("the name is reserved for factory");
    }
  });

  it("says the verify report was invalid, in the notes and in evidence.md", async () => {
    const run = queue("TASK-116");
    await engine(new FakeRunner(sessionWith({ nonsense: true }))).processNext();
    expect(evidenceNote()).toContain("The verify report was invalid");
    expect(evidenceNote()).not.toContain("Verify has not run");
    const md = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
    expect(md).toContain("The verify report was invalid");
  });

  it("keeps the first of two report entries for the same item and notes the duplicate", async () => {
    const run = queue("TASK-117");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["tests/out.log"], note: "first" },
        { kind: "ac", number: 1, status: "fail", method: "test", proof: "", artifacts: [], note: "second" },
        { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: ["docs.txt"], note: "" },
      ],
    });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const ac = store.listEvidenceResults(run.id).find((r) => r.kind === "ac")!;
    expect(ac.result).toBe("pass");
    expect(ac.note).toContain("first");
    expect(ac.note).toContain("1 duplicate report entry ignored");
  });

  it("captures uncommitted changes in factory/git-status.txt and links it from evidence.md", async () => {
    const run = queue("TASK-118");
    await engine(
      new FakeRunner(
        sessionWith(undefined, {}, async (_dir, cwd) => {
          await writeFile(join(cwd, "uncommitted.txt"), "x");
        }),
      ),
    ).processNext();
    expect(await readFile(join(evidenceDirOf(run), "factory", "git-status.txt"), "utf8")).toContain("uncommitted.txt");
    expect(await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8")).toContain("[factory/git-status.txt](factory/git-status.txt)");
  });

  it("copies the prepare logs through links and skips anything that is not a regular file", async () => {
    const run = queue("TASK-119");
    const outside = await mkdtemp(join(tmpdir(), "factory-outside-"));
    try {
      await writeFile(join(outside, "real.log"), "linked content");
      await engine(
        new FakeRunner(async () => {
          const prepare = join(home, "runs", String(run.id), "prepare");
          await symlink(join(outside, "real.log"), join(prepare, "02-linked.log"));
          await mkdir(join(prepare, "subdir"));
          return okResult();
        }),
        { worktree: { setup: ["echo ran"] } },
      ).processNext();
      const captured = join(evidenceDirOf(run), "factory", "prepare");
      expect((await readdir(captured)).sort()).toEqual(["01-setup.log", "02-linked.log"]);
      expect((await lstat(join(captured, "02-linked.log"))).isFile()).toBe(true);
      expect(await readFile(join(captured, "02-linked.log"), "utf8")).toBe("linked content");
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});

/** A test command for verify.tests: counts its invocations in a file, prints `output`, and exits with the next of `exits` (the last one repeats). */
const FIXTURE_SCRIPT = [
  'const fs = require("fs");',
  "const [counter, exits, out, mode] = process.argv.slice(2);",
  'fs.appendFileSync(counter, "run\\n");',
  'const n = fs.readFileSync(counter, "utf8").split("\\n").filter(Boolean).length;',
  'process.stdout.write(fs.readFileSync(out, "utf8"));',
  'if (mode === "hang-first" && n === 1) setTimeout(() => {}, 120000);',
  "else { const codes = exits.split(\",\").map(Number); process.exit(codes[Math.min(n, codes.length) - 1]); }",
].join("\n");

async function fixtureTests(opts: { exits?: number[]; output?: string; hangFirst?: boolean; name?: string } = {}) {
  const dir = join(home, "tests-fixture", opts.name ?? "default");
  await mkdir(dir, { recursive: true });
  const script = join(dir, "run-tests.cjs");
  const counter = join(dir, "counter.txt");
  const out = join(dir, "output.txt");
  await writeFile(script, FIXTURE_SCRIPT);
  await writeFile(out, opts.output ?? "all green\n");
  const quoted = [script, counter].map((p) => JSON.stringify(p));
  const command = `${JSON.stringify(process.execPath)} ${quoted[0]} ${quoted[1]} ${(opts.exits ?? [0]).join(",")} ${JSON.stringify(out)}${opts.hangFirst ? " hang-first" : ""}`;
  const invocations = async () => (await readFile(counter, "utf8").catch(() => "")).split("\n").filter(Boolean).length;
  return { command, config: { tests: command }, invocations };
}

describe("verify step", () => {
  const PROOF = "proof.txt";
  const NODE = JSON.stringify(process.execPath);
  const DEV_SERVER_START = `${NODE} -e "require('http').createServer((q,r)=>r.end('ok')).listen({port},'127.0.0.1')"`;
  const DEV_SERVER_URL = "http://127.0.0.1:{port}/";
  const URL_IN_PROMPT = /http:\/\/127\.0\.0\.1:\d+\//;

  const report = (overrides: Record<string, unknown> = {}) => ({
    writeUp: "# Verified\n\nChecked it.",
    driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [],
    criteria: [
      { kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: [PROOF], note: "worked" },
      { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: [PROOF], note: "read" },
    ],
    checks: [],
    ...overrides,
  });

  /** A verify session that saves files in the evidence folder, runs `act`, records a cost and returns the report. */
  const verifySession =
    (value: unknown = report(), opts: { files?: Record<string, string>; act?: (input: SessionRunInput, evidenceDir: string) => Promise<void> } = {}) =>
    async (input: SessionRunInput) => {
      const dir = evidenceOutputDir(home, store.getStep(input.stepId)!.runId);
      await mkdir(dir, { recursive: true });
      for (const [name, text] of Object.entries(opts.files ?? { [PROOF]: "proof\n" })) {
        await mkdir(dirname(join(dir, name)), { recursive: true });
        await writeFile(join(dir, name), text);
      }
      await opts.act?.(input, dir);
      store.recordSessionMetrics(input.stepId, { costUsd: 0.25 });
      return okResult({ sessionId: "sess-verify", output: { ok: true, value } });
    };

  /** An implement session that commits a tracked file and a .gitignore that hides dist/. */
  const implementWithCommit = async (input: SessionRunInput) => {
    await writeFile(join(input.cwd, ".gitignore"), "dist/\n");
    await writeFile(join(input.cwd, "app.txt"), "v1\n");
    await gitIn(input.cwd, "add", "-A");
    await gitIn(input.cwd, "commit", "-q", "-m", "work");
    return okResult();
  };

  const isUp = (url: string) => fetch(url).then(
    () => true,
    () => false,
  );
  const stepsOf = (runId: number, role: string) => store.listSteps(runId).filter((s) => s.role === role);
  const lastComment = () => backlog.comments.at(-1)!.text;

  it("runs a verify session in the worktree after implement and hands its report to the evidence step", async () => {
    const run = queueApproved("TASK-V1");
    savePlanOutput(run.id, "- check the thing");
    const runner = new FakeRunner(implementWithCommit, verifySession());
    const finished = await engine(runner, {}).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.verifyInputs).toHaveLength(1);
    const input = runner.verifyInputs[0]!;
    expect(input.cwd).toBe(finished!.worktreePath);
    expect(input.step).toBe("verify");
    expect(input.model).toBe(modelsSchema.parse({}).implement);
    // Verify's report comes only from the submit_report tool: no structured output is asked for.
    expect(input.outputSchema).toBeUndefined();
    expect(input.isSubmissionAccepted).toBeTypeOf("function");
    expect(input.preToolUseHooks).toHaveLength(1);
    expect(Object.keys(input.mcpServers ?? {})).toEqual([OPERATOR_QUESTION_SERVER]);
    expect(Object.keys(runner.inputs[0]!.mcpServers ?? {})).toEqual([OPERATOR_QUESTION_SERVER]);
    // The prompt carries the task as the evidence step numbers it, the plan and the diff against base.
    expect(input.prompt).toContain("## Acceptance criteria\n1. It works");
    expect(input.prompt).toContain("## Definition of done\n1. Docs updated");
    expect(input.prompt).toContain("- check the thing");
    expect(input.prompt).toContain("+v1");
    expect(input.prompt).toContain("The operator approves spending up to $2 in this verify session on live checks");
    expect(input.prompt).toContain(`The evidence folder is: ${evidenceOutputDir(home, run.id)}`);

    expect(store.listSteps(run.id).map((s) => s.role)).toEqual(["plan", "worktree", "prepare", "claim", "base-sync", "implement", "sync", "verify", "review", "evidence"]);
    const verify = stepsOf(run.id, "verify")[0]!;
    expect(verify).toMatchObject({ state: STEP_STATE.done, costUsd: 0.25, sessionId: "sess-verify" });
    expect(store.latestStepOutput(run.id, "verify", STEP_STATE.done)).toMatchObject({ writeUp: "# Verified\n\nChecked it." });
    expect(judgedOf(run.id).map((r) => [r.kind, r.result, r.artifacts])).toEqual([
      ["ac", "pass", [PROOF]],
      ["dod", "pass", [PROOF]],
    ]);
    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active, TEST_STATUSES.review]);
  });

  describe("submit_report", () => {
    const FILES = { [PROOF]: "proof\n" };
    /** A report with a qualified pass that has no qualifier and a step that gives both `frame` and `notObserved`. */
    const badReport = () =>
      report({
        criteria: [{ kind: "ac", number: 1, status: "qualified pass", method: "test", proof: "", artifacts: [PROOF], note: "limited" }],
        walkthrough: [{ scenario: "Open", spec: "loads", steps: [{ step: "Open it", caption: "page", frame: PROOF, notObserved: "the page" }] }],
      });
    /** A verify session that saves `files`, runs `script` (which calls submit_report as it likes) and ends with no structured output. */
    const scripted =
      (script: (input: SessionRunInput, dir: string) => Promise<void>, files: Record<string, string> = FILES) =>
      async (input: SessionRunInput) => {
        const dir = evidenceOutputDir(home, store.getStep(input.stepId)!.runId);
        await mkdir(dir, { recursive: true });
        for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
        await script(input, dir);
        store.recordSessionMetrics(input.stepId, { costUsd: 0.25 });
        return okResult({ sessionId: "sess-verify" });
      };
    const abortSession = async (input: SessionRunInput) => {
      await new Promise<void>((resolve) => {
        if (input.signal!.aborted) resolve();
        input.signal!.addEventListener("abort", () => resolve());
      });
      return okResult({ exitSubtype: "factory_aborted", isError: true, error: "session aborted by factory" });
    };
    /** Starts the engine, lets `session` run until it signals, then stops the engine: the verify step is left interrupted. */
    const interruptVerify = async (config: Record<string, unknown>, session: (input: SessionRunInput, dir: string, ready: () => void) => Promise<void>) => {
      let ready: () => void = () => {};
      const started = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const runner = new FakeRunner(undefined, async (input) => {
        await scripted((i, d) => session(i, d, ready))(input);
        return abortSession(input);
      });
      const eng = engine(runner, config);
      eng.start();
      await started;
      await eng.stop();
      return runner;
    };
    const noDownstream = (runId: number) => {
      expect(stepsOf(runId, "evidence")).toHaveLength(0);
      expect(stepsOf(runId, "review")).toHaveLength(0);
      expect(stepsOf(runId, "base-tests")).toHaveLength(0);
      expect(store.listEvidenceResults(runId)).toHaveLength(0);
      expect(store.getRun(runId)!.round).toBe(1);
    };

    it("takes a valid report on the first submission: one session, one stored report, an accepted first-pass event and log line", async () => {
      const run = queue("TASK-S1");
      const { logger, lines } = recordingLogger();
      let answer: Awaited<ReturnType<typeof submitReport>> | undefined;
      const runner = new FakeRunner(undefined, scripted(async (input) => void (answer = await submitReport(input, report()))));
      const finished = await engine(runner, {}, undefined, undefined, { logger }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(answer).toMatchObject({ accepted: true, attempt: "1 of 3", remaining: 2 });
      expect(runner.verifyInputs).toHaveLength(1);
      expect(runner.verifyInputs[0]!.outputSchema).toBeUndefined();
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.done]);
      expect(store.latestStepOutput(run.id, "verify", STEP_STATE.done)).toMatchObject({ writeUp: "# Verified\n\nChecked it." });
      expect(submissionEvents(run.id)).toEqual([expect.objectContaining({ outcome: "accepted", attempt: 1, path: "first-pass", reasons: [] })]);
      const logged = lines.filter((l) => l.message === ENGINE_LOG.verifySubmission);
      expect(logged.map((l) => l.fields)).toEqual([expect.objectContaining({ runId: run.id, attempt: 1, outcome: "accepted", path: "first-pass" })]);
      expect(JSON.stringify(store.listEvents({ kind: ENGINE_EVENT.verifySubmission }))).not.toContain("Checked it.");
    });

    it("rejects an invalid report with every error, then accepts the corrected one in the same session, round and evidence folder", async () => {
      const run = queue("TASK-S2");
      const { logger, lines } = recordingLogger();
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      let before: unknown;
      const runner = new FakeRunner(
        undefined,
        scripted(async (input, dir) => {
          answers.push(await submitReport(input, badReport()));
          // Nothing is published by a rejection, and the evidence already saved stays.
          before = { output: store.getStepOutput(input.stepId), proof: await readFile(join(dir, PROOF), "utf8"), results: store.listEvidenceResults(run.id).length };
          await writeFile(join(dir, "extra.txt"), "more evidence\n");
          answers.push(await submitReport(input, report({ criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["extra.txt"], note: "n" }, { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: [PROOF], note: "n" }] })));
        }),
      );
      const finished = await engine(runner, {}, undefined, undefined, { logger }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(answers[0]).toMatchObject({ accepted: false, attempt: "1 of 3", remaining: 2 });
      expect(answers[0]!.errors!.map((e) => e.path)).toEqual(expect.arrayContaining(["criteria[0].qualifier", "walkthrough[0].steps[0]"]));
      for (const e of answers[0]!.errors!) expect(e.guidance.length).toBeGreaterThan(0);
      expect(answers[1]).toMatchObject({ accepted: true, attempt: "2 of 3" });
      expect(before).toEqual({ output: undefined, proof: "proof\n", results: 0 });
      expect(runner.verifyInputs).toHaveLength(1);
      expect(stepsOf(run.id, "verify")).toHaveLength(1);
      expect(submissionEvents(run.id).map((e) => [e.outcome, e.attempt, e.path])).toEqual([["rejected", 1, undefined], ["accepted", 2, "recovery"]]);
      expect(submissionEvents(run.id)[0]!.reasons.join("\n")).toContain("criteria[0].qualifier");
      expect(lines.filter((l) => l.message === ENGINE_LOG.verifySubmission).map((l) => [l.fields.attempt, l.fields.outcome])).toEqual([[1, "rejected"], [2, "accepted"]]);
      expect(judgedOf(run.id).map((r) => r.artifacts)).toEqual([["extra.txt"], [PROOF]]);
    });

    it("blocks on the third rejection with the attempt count, paths and guidance, and publishes nothing", async () => {
      const run = queue("TASK-S3");
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      const runner = new FakeRunner(
        undefined,
        scripted(async (input) => {
          for (let i = 0; i < 3; i++) answers.push(await submitReport(input, badReport()));
          answers.push(await submitReport(input, report()));
        }),
      );
      const finished = await engine(runner, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(answers.map((a) => [a.accepted, a.attempt])).toEqual([[false, "1 of 3"], [false, "2 of 3"], [false, "3 of 3"], [false, "3 of 3"]]);
      expect(answers[2]!.message).toContain("no submissions remain");
      expect(answers[3]!.message).toContain("No submissions remain");
      expect(finished!.outcome).toContain("not accepted after 3 of 3 submissions");
      expect(finished!.outcome).toContain("criteria[0].qualifier");
      expect(finished!.outcome).toContain("to fix:");
      expect(submissionEvents(run.id).map((e) => e.outcome)).toEqual(["rejected", "rejected", "rejected"]);
      expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
      expect(store.getStepOutput(stepsOf(run.id, "verify")[0]!.id)).toBeUndefined();
      noDownstream(run.id);
    });

    it("blocks a session that ends after one rejection, naming that rejection", async () => {
      const run = queue("TASK-S3B");
      const runner = new FakeRunner(undefined, scripted(async (input) => void (await submitReport(input, badReport()))));
      const finished = await engine(runner, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("not accepted after 1 of 3 submissions");
      expect(finished!.outcome).toContain("walkthrough[0].steps[0]");
      noDownstream(run.id);
    });

    it("blocks a session that never submits, whatever its final text or structured output says", async () => {
      const fenced = `\`\`\`json\n${JSON.stringify(report())}\n\`\`\``;
      for (const [taskId, result] of [
        ["TASK-S4A", okResult({ resultText: "all verified" })],
        ["TASK-S4B", okResult({ resultText: fenced })],
        ["TASK-S4C", okResult({ output: { ok: true, value: report() } })],
      ] as const) {
        const run = queue(taskId);
        const runner = new FakeRunner(undefined, () => result);
        runner.autoSubmit = false;
        const finished = await engine(runner, {}).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain("never called submit_report");
        expect(submissionEvents(run.id)).toHaveLength(0);
        expect(store.getStepOutput(stepsOf(run.id, "verify")[0]!.id)).toBeUndefined();
        noDownstream(run.id);
        store.updateRun(run.id, { state: RUN_STATE.done });
      }
    });

    it("keeps the count across an interruption: the second session has two submissions left and the fourth call is refused", async () => {
      const run = queue("TASK-S5");
      await interruptVerify({}, async (input, _dir, ready) => {
        expect((await submitReport(input, badReport())).attempt).toBe("1 of 3");
        ready();
      });
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      const second = new FakeRunner(
        undefined,
        scripted(async (input) => {
          for (let i = 0; i < 3; i++) answers.push(await submitReport(input, badReport()));
        }),
      );
      const finished = await engine(second, {}).processNext();
      expect(second.verifyInputs[0]!.prompt).toContain("Submissions already used for this step: 1 of 3");
      expect(answers.map((a) => a.attempt)).toEqual(["2 of 3", "3 of 3", "3 of 3"]);
      expect(answers[2]!.message).toContain("No submissions remain");
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(submissionEvents(run.id).map((e) => e.outcome)).toEqual(["rejected", "rejected", "rejected"]);
    });

    it("sends the interrupted note, then the dev-server note, then the submissions-used note when an interrupted verify step resumes its session", async () => {
      const run = queue("TASK-S5B");
      const config = { verify: { app: { start: DEV_SERVER_START, url: DEV_SERVER_URL } } };
      await interruptVerify(config, async (input, _dir, ready) => {
        expect((await submitReport(input, badReport())).attempt).toBe("1 of 3");
        ready();
      });
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
      const second = new FakeRunner(undefined, scripted(async () => {}));
      await engine(second, config).processNext();
      const prompt = second.verifyInputs[0]!.prompt;
      const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(prompt)![0];
      expect(second.verifyInputs[0]!.resumeSessionId).toBe("sess-1");
      expect(prompt).toBe(`${INTERRUPTED_NOTE}\n\n${devServerRestartedNote(url)}\n\n${submissionsUsedNote(1)}`);
    });

    it("publishes an accepted report once after a restart, with no new session and no second run of the test command", async () => {
      const fixture = await fixtureTests();
      const run = queue("TASK-S6");
      await interruptVerify({ verify: fixture.config }, async (input, _dir, ready) => {
        expect((await submitReport(input, report())).accepted).toBe(true);
        ready();
      });
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
      const second = new FakeRunner(undefined, () => {
        throw new Error("no new verify session is expected");
      });
      const finished = await engine(second, { verify: fixture.config }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(second.verifyInputs).toHaveLength(0);
      expect(await fixture.invocations()).toBe(1);
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
      expect(submissionEvents(run.id).map((e) => e.outcome)).toEqual(["accepted"]);
      expect(store.listSteps(run.id).filter((s) => s.role === "verify" && store.getStepOutput(s.id) !== undefined && s.state === STEP_STATE.done)).toHaveLength(1);
      expect(store.latestStepOutput(run.id, "verify", STEP_STATE.done)).toMatchObject({ testRun: { command: fixture.command, exitCode: 0 } });
      expect(stepsOf(run.id, "evidence")).toHaveLength(1);
    });

    it("refuses duplicate, concurrent and late calls without a second write", async () => {
      const run = queue("TASK-S7");
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      let stored: unknown;
      const runner = new FakeRunner(
        undefined,
        scripted(async (input) => {
          answers.push(...(await Promise.all([submitReport(input, report()), submitReport(input, report({ writeUp: "second" }))])));
          stored = store.getStepOutput(input.stepId);
          answers.push(await submitReport(input, report({ writeUp: "late" })));
        }),
      );
      const finished = await engine(runner, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(answers.map((a) => a.accepted)).toEqual([true, false, false]);
      expect(answers[1]!.message).toContain("already accepted");
      expect(stored).toMatchObject({ writeUp: "# Verified\n\nChecked it." });
      expect(submissionEvents(run.id).map((e) => e.outcome)).toEqual(["accepted"]);
      expect(store.latestStepOutput(run.id, "verify", STEP_STATE.done)).toMatchObject({ writeUp: "# Verified\n\nChecked it." });
    });

    it("rejects failure names the saved log does not contain, points at the log, and compares with base once after the correction", async () => {
      const FAILED = "src/a.test.ts > adds numbers";
      const fixture = await fixtureTests({ exits: [1], output: `\u001b[31mFAIL\u001b[0m ${FAILED}\n` });
      const run = queue("TASK-S8");
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      const runner = new FakeRunner(
        undefined,
        scripted(async (input) => {
          answers.push(await submitReport(input, report({ testRun: { failures: ["src/zzz.test.ts > invented"], excerpt: "x" } })));
          expect(stepsOf(run.id, "base-tests")).toHaveLength(0);
          answers.push(await submitReport(input, report({ testRun: { failures: [FAILED], excerpt: `FAIL ${FAILED}` } })));
        }),
      );
      runner.baseBehavior = () => okResult({ output: { ok: true, value: { results: [{ test: FAILED, failsOnBase: true, note: "ran" }], summary: "s" } } });
      const finished = await engine(runner, { verify: fixture.config }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(answers[0]!.errors).toEqual([
        expect.objectContaining({ path: "testRun.failures[0]", reason: expect.stringContaining("src/zzz.test.ts > invented"), guidance: expect.stringContaining("test-run.log") }),
      ]);
      expect(answers[1]!.accepted).toBe(true);
      expect(stepsOf(run.id, "base-tests")).toHaveLength(1);
      expect(await fixture.invocations()).toBe(1);
      expect(runner.verifyInputs).toHaveLength(1);
    });

    it("accepts a truthful report of failing tests, then compares with base and starts one verify fix round", async () => {
      const FAILED = "src/a.test.ts > adds numbers";
      const fixture = await fixtureTests({ exits: [1], output: `FAIL ${FAILED}\n` });
      const run = queue("TASK-S9");
      const runner = new FakeRunner(
        undefined,
        scripted(async (input) => {
          const failing = report({ criteria: [{ kind: "ac", number: 1, status: "fail", method: "test", proof: "", artifacts: [PROOF], note: "the test fails" }, { kind: "dod", number: 1, status: "pass", method: "test", proof: "", artifacts: [PROOF], note: "n" }], testRun: { failures: [FAILED], excerpt: `FAIL ${FAILED}` } });
          expect((await submitReport(input, failing)).accepted).toBe(true);
        }),
      );
      runner.baseBehavior = () => okResult({ output: { ok: true, value: { results: [{ test: FAILED, failsOnBase: false, note: "passes on base" }], summary: "s" } } });
      await engine(runner, { verify: fixture.config, review: { maxFixRounds: 1 } }).processNext();
      const fixRounds = store.listEvents({ kind: ENGINE_EVENT.roundStarted }).filter((e) => {
        const p = e.payload as { runId: number; from?: string; fix?: { source?: string } };
        return p.runId === run.id && p.from === "fix" && p.fix?.source === "verify";
      });
      expect(fixRounds).toHaveLength(1);
      // Round 1: one acceptance, one comparison with base.
      expect(store.listSteps(run.id, 1).filter((s) => s.role === "base-tests")).toHaveLength(1);
      const roundOneEvents = store.listEvents({ kind: ENGINE_EVENT.verifySubmission }).map((e) => e.payload as { runId: number; round: number; outcome: string }).filter((p) => p.runId === run.id && p.round === 1);
      expect(roundOneEvents.map((p) => p.outcome)).toEqual(["accepted"]);
    });

    it("refuses a call after the agent changed the worktree without using a submission, and blocks the run on the change", async () => {
      const run = queue("TASK-S10");
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      const runner = new FakeRunner(
        implementWithCommit,
        scripted(async (input) => {
          await writeFile(join(input.cwd, "app.txt"), "changed by verify\n");
          answers.push(await submitReport(input, report()));
          await writeFile(join(input.cwd, "app.txt"), "v1\n");
          answers.push(await submitReport(input, report()));
        }),
      );
      const finished = await engine(runner, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(answers.map((a) => a.accepted)).toEqual([false, false]);
      expect(answers[0]!.message).toContain("worktree changed");
      expect(answers[0]!.attempt).toBe("0 of 3");
      expect(submissionEvents(run.id).map((e) => e.outcome)).toEqual(["refused-safety", "refused-safety"]);
      expect(store.getStepOutput(stepsOf(run.id, "verify")[0]!.id)).toBeUndefined();
      noDownstream(run.id);
    });

    it("refuses a call made while the engine stops, writes nothing and publishes nothing", async () => {
      const run = queue("TASK-S11");
      let late: Awaited<ReturnType<typeof submitReport>> | undefined;
      let ready: () => void = () => {};
      const started = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const runner = new FakeRunner(undefined, async (input) => {
        ready();
        await abortSession(input);
        late = await submitReport(input, report());
        return okResult({ exitSubtype: "factory_aborted", isError: true, error: "session aborted by factory" });
      });
      const eng = engine(runner);
      eng.start();
      await started;
      await eng.stop();
      expect(late).toMatchObject({ accepted: false });
      expect(late!.message).toContain("stopping");
      expect(submissionEvents(run.id)).toHaveLength(0);
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
      expect(store.getStepOutput(stepsOf(run.id, "verify")[0]!.id)).toBeUndefined();
    });

    it("discards an accepted report when the session then hits a turn limit, and blocks on the limit", async () => {
      const run = queue("TASK-S13");
      const runner = new FakeRunner(undefined, async (input) => {
        await scripted(async (i) => void (await submitReport(i, report())))(input);
        return okResult({ exitSubtype: "error_max_turns", isError: true });
      });
      const finished = await engine(runner, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("max turns");
      expect(submissionEvents(run.id).map((e) => e.outcome)).toEqual(["accepted"]);
      expect(store.latestStepOutput(run.id, "verify", STEP_STATE.done)).toBeUndefined();
      noDownstream(run.id);
    });

    it("gives a resumed run three fresh submissions after the operator resumes a blocked step", async () => {
      const run = queue("TASK-S14");
      const first = new FakeRunner(undefined, scripted(async (input) => void (await submitReport(input, badReport()))));
      const eng = engine(first, {});
      expect((await eng.processNext())!.state).toBe(RUN_STATE.blocked);
      await eng.resumeRun(run.id, "cli", {});
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      const second = new FakeRunner(undefined, scripted(async (input) => void answers.push(await submitReport(input, report()))));
      const finished = await engine(second, {}).processNext();
      expect(answers[0]).toMatchObject({ accepted: true, attempt: "1 of 3" });
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("keeps the count when the verify step asks the operator a question and the reply resumes it", async () => {
      const run = queue("TASK-S15");
      const first = new FakeRunner(
        undefined,
        scripted(async (input) => {
          expect((await submitReport(input, badReport())).attempt).toBe("1 of 3");
          await askOperator(input, "Which user?");
        }),
      );
      const eng = engine(first, {});
      const asked = await eng.processNext();
      expect(asked!.state).toBe(RUN_STATE.awaitingHuman);
      await eng.reply(run.id, "admin");
      const answers: Awaited<ReturnType<typeof submitReport>>[] = [];
      const second = new FakeRunner(undefined, scripted(async (input) => void answers.push(await submitReport(input, report()))));
      const finished = await engine(second, {}).processNext();
      expect(answers[0]).toMatchObject({ accepted: true, attempt: "2 of 3" });
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    });
  });

  it("says in the task notes when factory ended the verify session after its output", async () => {
    queue("TASK-V1E");
    const logged: string[] = [];
    const inner = verifySession();
    const runner = new FakeRunner(implementWithCommit, async (input) => ({
      ...(await inner(input)),
      exitSubtype: "factory_ended_after_output",
      resultText: null,
    }));
    const finished = await engine(runner, {}, undefined, (m) => logged.push(m)).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(logged.some((l) => l.includes("verify session ended by factory after it returned its output"))).toBe(true);
    const note = backlog.notes.find((n) => n.text.startsWith("Verify session:"));
    expect(note?.text).toContain("The session was ended by factory after it returned its output");
  });

  it("states the project's verify.liveCheckUsd in the verify prompt", async () => {
    queue("TASK-V9");
    const runner = new FakeRunner(undefined, verifySession());
    await engine(runner, { verify: { liveCheckUsd: 5 } }).processNext();
    expect(runner.verifyInputs[0]!.prompt).toContain("The operator approves spending up to $5 in this verify session on live checks");
  });

  it("uses models.verify when set and falls back to the implement model otherwise", async () => {
    const withVerify = new FakeRunner(undefined, verifySession());
    queue("TASK-V2");
    await engine(withVerify, { models: { implement: "m-impl", review: "m-rev", verify: "m-ver" } }).processNext();
    expect(withVerify.inputs[0]!.model).toBe("m-impl");
    expect(withVerify.verifyInputs[0]!.model).toBe("m-ver");

    const fallback = new FakeRunner(undefined, verifySession());
    queue("TASK-V2B");
    await engine(fallback, { models: { implement: "m-impl", review: "m-rev" } }).processNext();
    expect(fallback.verifyInputs[0]!.model).toBe("m-impl");
  });

  it("with no verify config the session still runs, with no dev server and no test rerun", async () => {
    queue("TASK-V3");
    const runner = new FakeRunner(undefined, verifySession());
    const finished = await engine(runner, {}).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    const prompt = runner.verifyInputs[0]!.prompt;
    expect(prompt).not.toContain("## App");
    expect(prompt).not.toContain("testRun");
    expect(existsSync(join(evidenceOutputDir(home, finished!.id), "dev-server.log"))).toBe(false);
  });

  it("tells the agent to report missing guidance with driveGuidance", async () => {
    queue("TASK-V3B");
    const runner = new FakeRunner(undefined, verifySession());
    await engine(runner, {}).processNext();
    const prompt = runner.verifyInputs[0]!.prompt;
    expect(prompt).toContain("a verification skill under .claude/skills, CLAUDE.md and AGENTS.md");
    expect(prompt).toContain("set `driveGuidance.found` to false");
  });

  describe("guidance for driving the app", () => {
    const removeClaudeMd = async () => {
      await gitIn(repo, "rm", "-q", "CLAUDE.md");
      await gitIn(repo, "commit", "-q", "-m", "drop CLAUDE.md");
    };

    it("blocks the run before the session and names what is missing when the repo has no guidance", async () => {
      await removeClaudeMd();
      const run = queue("TASK-G1");
      const runner = new FakeRunner(undefined, verifySession());
      const finished = await engine(runner, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(runner.verifyInputs).toHaveLength(0);
      expect(finished!.outcome).toContain("no documented way to drive the real app");
      expect(finished!.outcome).toContain("no skill with a SKILL.md under .claude/skills");
      expect(finished!.outcome).toContain("CLAUDE.md or AGENTS.md");
      expect(lastComment()).toContain("blocked: verify");
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
    });

    it("runs verify when the project config gives instructions for the app", async () => {
      await removeClaudeMd();
      queue("TASK-G2");
      const runner = new FakeRunner(undefined, verifySession());
      const finished = await engine(runner, { verify: { app: { url: "http://127.0.0.1:9/", instructions: "Open the page and click." } } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(runner.verifyInputs).toHaveLength(1);
    });

    it("blocks the run, keeping the report, when the agent reports it found no way to drive the app", async () => {
      const run = queue("TASK-G3");
      const value = report({ driveGuidance: { found: false, source: "CLAUDE.md only covers unit tests" } });
      const finished = await engine(new FakeRunner(undefined, verifySession(value)), {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("found no documented way to drive the real app: CLAUDE.md only covers unit tests");
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
      expect(store.listSteps(run.id).find((s) => s.role === "verify")!.state).toBe(STEP_STATE.failed);
    });
  });

  describe("dev server", () => {
    const app = { app: { start: DEV_SERVER_START, url: DEV_SERVER_URL, instructions: "Log in as demo." } };

    it("starts it before the session, gives its URL in the prompt and stops it afterwards", async () => {
      const run = queue("TASK-V4");
      let upDuringSession = false;
      let urlSeen = "";
      const runner = new FakeRunner(
        undefined,
        verifySession(report(), {
          act: async (input) => {
            urlSeen = URL_IN_PROMPT.exec(input.prompt)![0];
            upDuringSession = await isUp(urlSeen);
          },
        }),
      );
      const finished = await engine(runner, { verify: app }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(upDuringSession).toBe(true);
      expect(await isUp(urlSeen)).toBe(false);
      expect(runner.verifyInputs[0]!.prompt).toContain("Log in as demo.");
      expect(existsSync(join(evidenceOutputDir(home, run.id), "dev-server.log"))).toBe(true);
    });

    it("stops it when the session fails", async () => {
      queue("TASK-V4B");
      let urlSeen = "";
      const runner = new FakeRunner(undefined, async (input) => {
        urlSeen = URL_IN_PROMPT.exec(input.prompt)![0];
        throw new Error("session crashed");
      });
      const finished = await engine(runner, { verify: app }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(await isUp(urlSeen)).toBe(false);
    });

    it("stops it when the engine is stopped mid-session, leaving the verify step interrupted", async () => {
      const run = queue("TASK-V4C");
      let urlSeen = "";
      let markStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const runner = new FakeRunner(undefined, async (input) => {
        urlSeen = URL_IN_PROMPT.exec(input.prompt)![0];
        markStarted();
        await new Promise<void>((resolve) => input.signal!.addEventListener("abort", () => resolve()));
        return okResult({ exitSubtype: "factory_aborted", isError: true, error: "session aborted by factory" });
      });
      const eng = engine(runner, { verify: app });
      eng.start();
      await started;
      expect(await isUp(urlSeen)).toBe(true);
      await eng.stop();
      expect(await isUp(urlSeen)).toBe(false);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.verify);
      expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.interrupted);
    });

    it("blocks the run when the dev server exits before it is ready, without starting a session", async () => {
      const run = queue("TASK-V4D");
      const runner = new FakeRunner(undefined, verifySession());
      const finished = await engine(runner, { verify: { app: { start: "exit 3", url: DEV_SERVER_URL } } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(runner.verifyInputs).toHaveLength(0);
      expect(lastComment()).toContain("blocked: verify");
      expect(lastComment()).toContain("the dev server did not start");
      expect(lastComment()).toContain("exit code 3");
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
    });

    it("blocks the run when the dev server never answers", async () => {
      queue("TASK-V4E");
      const runner = new FakeRunner(undefined, verifySession());
      const never = { app: { start: `${NODE} -e "setInterval(()=>{},1000)"`, url: DEV_SERVER_URL } };
      const finished = await engine(runner, { verify: never }, undefined, undefined, { devServerReadyTimeoutMs: 400 }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(runner.verifyInputs).toHaveLength(0);
      expect(lastComment()).toMatch(/dev server did not start: dev server did not answer http:\/\/127\.0\.0\.1:\d+\/ within 400 ms/);
    });

    it("gives the URL without starting anything when verify.app has no start command", async () => {
      queue("TASK-V4F");
      const runner = new FakeRunner(undefined, verifySession());
      await engine(runner, { verify: { app: { url: "http://localhost:9999/" } } }).processNext();
      expect(runner.verifyInputs[0]!.prompt).toContain("The app is reachable at http://localhost:9999/.");
    });
  });

  describe("worktree must not change", () => {
    const blockedBy = async (act: (cwd: string) => Promise<void>, taskId: string) => {
      const run = queueApproved(taskId);
      const runner = new FakeRunner(implementWithCommit, verifySession(report(), { act: (input) => act(input.cwd) }));
      const finished = await engine(runner).processNext();
      return { run, finished: finished! };
    };

    it.each([
      ["edits a tracked file", async (cwd: string) => writeFile(join(cwd, "app.txt"), "v2\n"), "app.txt"],
      ["creates an untracked file", async (cwd: string) => writeFile(join(cwd, "new.txt"), "n\n"), "new.txt"],
      [
        "commits a change",
        async (cwd: string) => {
          await writeFile(join(cwd, "committed.txt"), "c\n");
          await gitIn(cwd, "add", "-A");
          await gitIn(cwd, "commit", "-q", "-m", "verify commit");
        },
        "committed.txt",
      ],
    ])("blocks the run when the session %s, listing the path", async (_label, act, path) => {
      const { run, finished } = await blockedBy(act, "TASK-V5");
      expect(finished.state).toBe(RUN_STATE.blocked);
      expect(finished.outcome).toContain("verify changed the worktree");
      expect(finished.outcome).toContain(path);
      expect(lastComment()).toContain("blocked: verify");
      expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
      expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);
    });

    describe("a base that moves during the run", () => {
      const BACKLOG_FILE = join("backlog", "tasks", "task-1 - x.md");
      /** Commits a change to a backlog file on main, as factory does when it moves a task's status. */
      const advanceMainBacklog = async (text: string) => {
        await mkdir(join(repo, "backlog", "tasks"), { recursive: true });
        await writeFile(join(repo, BACKLOG_FILE), text);
        await gitIn(repo, "add", "-A");
        await gitIn(repo, "commit", "-q", "-m", "backlog on main");
      };
      const revertEvents = () => store.listEvents({ projectId: project.id }).filter((e) => e.kind === "run.backlogReverted");

      it("keeps backlog changes that arrive by an agent merge of main and reaches review without blocking", async () => {
        await advanceMainBacklog("v1\n");
        const run = queue("TASK-V9");
        const runner = new FakeRunner(
          async (input) => {
            await advanceMainBacklog("v2 from main\n");
            await implementWithCommit(input);
            await gitIn(input.cwd, "merge", "-q", "--no-edit", "main");
            return okResult();
          },
          verifySession(report()),
        );
        const finished = await engine(runner).processNext();
        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(readFileSync(join(finished!.worktreePath!, BACKLOG_FILE), "utf8")).toBe("v2 from main\n");
        expect(revertEvents()).toHaveLength(0);
        expect(backlog.comments.some((c) => c.text.includes("reverted"))).toBe(false);
        expect(stepsOf(run.id, "review")).toHaveLength(1);
        expect(stepsOf(run.id, "evidence")).toHaveLength(1);
      });

      it("does not count factory's own revert commit during verify as a verify change, in verify or review", async () => {
        await advanceMainBacklog("v1\n");
        const older = (await gitIn(repo, "rev-parse", "HEAD")) as { stdout: string };
        queue("TASK-V11");
        const runner = new FakeRunner(
          async (input) => {
            await advanceMainBacklog("v2 from main\n");
            await gitIn(input.cwd, "merge", "-q", "--no-edit", "main");
            return okResult();
          },
          // Moving main back shifts the merge base, so the revert after verify has to commit.
          verifySession(report(), { act: (input) => gitIn(input.cwd, "update-ref", "refs/heads/main", older.stdout.trim()).then(() => undefined) }),
        );
        const finished = await engine(runner).processNext();
        expect(finished!.outcome).toBeNull();
        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(revertEvents()).toHaveLength(1);
        const baselines = store.listEvents({ projectId: project.id }).filter((e) => e.kind === "run.verifyBaseline");
        expect(baselines).toHaveLength(2);
      });

      it("still reverts the agent's own backlog edit when it also merged main", async () => {
        await advanceMainBacklog("v1\n");
        queue("TASK-V10");
        const runner = new FakeRunner(
          async (input) => {
            await advanceMainBacklog("v2 from main\n");
            await gitIn(input.cwd, "merge", "-q", "--no-edit", "main");
            await writeFile(join(input.cwd, "backlog", "tasks", "task-9 - agent.md"), "agent\n");
            return okResult();
          },
          verifySession(report()),
        );
        const finished = await engine(runner).processNext();
        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(existsSync(join(finished!.worktreePath!, "backlog", "tasks", "task-9 - agent.md"))).toBe(false);
        expect(readFileSync(join(finished!.worktreePath!, BACKLOG_FILE), "utf8")).toBe("v2 from main\n");
        const events = revertEvents();
        expect(events).toHaveLength(1);
        expect((events[0]!.payload as { paths: string[] }).paths).toEqual(["backlog/tasks/task-9 - agent.md"]);
      });
    });

    it("lets a git-ignored file through", async () => {
      const { finished } = await blockedBy(async (cwd) => {
        await mkdir(join(cwd, "dist"), { recursive: true });
        await writeFile(join(cwd, "dist/out.js"), "built\n");
      }, "TASK-V5B");
      expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("blocks a change to a file that was already modified before the session", async () => {
      const run = queue("TASK-V5C");
      const implement = async (input: SessionRunInput) => {
        await implementWithCommit(input);
        await writeFile(join(input.cwd, "app.txt"), "dirty\n");
        return okResult();
      };
      const runner = new FakeRunner(implement, verifySession(report(), { act: (input) => writeFile(join(input.cwd, "app.txt"), "dirtier\n") }));
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("app.txt");
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
    });

    it("reverts a task file edit as after implement, comments on it, and blocks the run", async () => {
      const { finished } = await blockedBy(async (cwd) => {
        await mkdir(join(cwd, "backlog/tasks"), { recursive: true });
        await writeFile(join(cwd, "backlog/tasks/task-9 - X.md"), "edit\n");
      }, "TASK-V5D");
      expect(finished.state).toBe(RUN_STATE.blocked);
      expect(existsSync(join(finished.worktreePath!, "backlog/tasks/task-9 - X.md"))).toBe(false);
      expect(backlog.comments.some((c) => c.text.includes("reverted: changes the agent made under the backlog folder"))).toBe(true);
    });
  });

  describe("test run by factory", () => {
    const FILES = { [PROOF]: "proof\n" };
    const agentRun = (failures?: string[], excerpt?: string) => report({ testRun: { ...(failures ? { failures } : {}), ...(excerpt ? { excerpt } : {}) } });
    const testLog = (runId: number, name = "test-run.log") => readFile(join(evidenceOutputDir(home, runId), name), "utf8");

    it("runs the configured command once, gives Verify the result and stores factory's own values, whatever the extra checks do (run 90)", async () => {
      const fixture = await fixtureTests();
      const run = queue("TASK-V6");
      // The agent saves extra checks, one of them combining a PATH setup with another command, and reports its own testRun fields.
      const runner = new FakeRunner(
        undefined,
        verifySession(report({ testRun: { command: "something else", exitCode: 7, transcript: "elsewhere.log" } }), {
          files: FILES,
          act: async (input, dir) => {
            await saveCheck("echo extra one", "extra-1.log", { cwd: input.cwd, evidenceDir: dir });
            await saveCheck(`export PATH="$PATH:/usr/local/bin"; ${NODE} -e "console.log('isolation ok')"`, "extra-2.log", { cwd: input.cwd, evidenceDir: dir });
          },
        }),
      );
      const finished = await engine(runner, { verify: fixture.config }).processNext();

      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(await fixture.invocations()).toBe(1);
      const prompt = runner.verifyInputs[0]!.prompt;
      expect(prompt).toContain(`Factory already ran the project's test command in the worktree: \`${fixture.command}\``);
      expect(prompt).toContain("It exited with code 0; the full output is in `test-run.log`");
      expect(prompt).not.toContain("Run it through the factory");
      expect(prompt).not.toContain("and `testRun`");
      const stored = store.latestStepOutput(run.id, "verify", STEP_STATE.done) as { testRun: unknown };
      expect(stored.testRun).toEqual({ command: fixture.command, exitCode: 0, transcript: "test-run.log" });
      const rows = stepsOf(run.id, "test-run");
      expect(rows.map((s) => s.state)).toEqual([STEP_STATE.done]);
      expect(store.getStepOutput(rows[0]!.id)).toMatchObject({ command: fixture.command, exitCode: 0, log: "test-run.log" });
      const log = await testLog(run.id);
      expect(log.startsWith(`$ ${fixture.command}\nall green\n`)).toBe(true);
      expect(log).toContain("[exit code: 0]");
      expect(stepsOf(run.id, "evidence")).toHaveLength(1);
    });

    it("runs no tests and asks for none when the project sets no test command, and drops a testRun the agent reports", async () => {
      const run = queue("TASK-V6C");
      const runner = new FakeRunner(undefined, verifySession(report({ testRun: { failures: ["a"], excerpt: "x" } }), { files: FILES }));
      expect((await engine(runner, {}).processNext())!.state).toBe(RUN_STATE.awaitingHuman);
      expect(stepsOf(run.id, "test-run")).toHaveLength(0);
      expect(existsSync(join(evidenceOutputDir(home, run.id), "test-run.log"))).toBe(false);
      expect(runner.verifyInputs[0]!.prompt).not.toContain("Factory already ran");
      expect((store.latestStepOutput(run.id, "verify", STEP_STATE.done) as { testRun?: unknown }).testRun).toBeUndefined();
    });

    it("asks for the failing tests, and only for them, when the run exited non-zero", async () => {
      const fixture = await fixtureTests({ exits: [1], output: "FAIL src/a.test.ts > adds numbers\n" });
      queue("TASK-V6P");
      const runner = new FakeRunner(undefined, verifySession(agentRun(["src/a.test.ts > adds numbers"]), { files: FILES }));
      runner.baseBehavior = () => okResult({ output: { ok: true, value: { results: [{ test: "src/a.test.ts > adds numbers", failsOnBase: true, note: "ran it" }], summary: "s" } } });
      await engine(runner, { verify: fixture.config }).processNext();
      const prompt = runner.verifyInputs[0]!.prompt;
      expect(prompt).toContain("It exited with code 1");
      expect(prompt).toContain("list every failing test in `testRun.failures`");
      expect(prompt).toContain("and `testRun` (the failing tests and an excerpt)");
    });

    describe("a test command that cannot give a usable result", () => {
      const NEVER = `${NODE} -e "setTimeout(() => {}, 60000)"`;

      it.each([
        ["times out", NEVER, { testRunTimeoutMs: 300 }, "timed out after 300 ms"],
        ["is killed before it exits", "kill -9 $$", {}, "did not start or was killed before it exited"],
      ])("blocks the run, without a verify session, when the command %s", async (_label, command, extra, reason) => {
        const run = queue("TASK-V6B");
        const runner = new FakeRunner(undefined, verifySession(report(), { files: FILES }));
        const finished = await engine(runner, { verify: { tests: command } }, undefined, undefined, extra).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain(reason);
        expect(finished!.outcome).toContain(command);
        expect(finished!.outcome).toContain("test-run.log");
        expect(runner.verifyInputs).toHaveLength(0);
        expect(stepsOf(run.id, "test-run").map((s) => s.state)).toEqual([STEP_STATE.failed]);
        expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
        expect(stepsOf(run.id, "evidence")).toHaveLength(0);
      });

      it.each([
        ["is deleted", (log: string) => `rm -f ${JSON.stringify(log)}`, "the file is missing"],
        ["has lost its header", (log: string) => `: > ${JSON.stringify(log)}`, "no command line or exit code footer"],
      ])("blocks the run when the log %s", async (_label, make, reason) => {
        const run = queue("TASK-V6L");
        const runner = new FakeRunner(undefined, verifySession(report(), { files: FILES }));
        const command = make(join(evidenceOutputDir(home, run.id), "test-run.log"));
        const finished = await engine(runner, { verify: { tests: command } }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain(reason);
        expect(runner.verifyInputs).toHaveLength(0);
      });
    });

    describe("failing tests compared with the base commit", () => {
      const FAILED = "src/a.test.ts > adds numbers";
      const OTHER = "src/b.test.ts > subtracts";
      const ANSI_OUTPUT = `\u001b[31mFAIL\u001b[0m ${FAILED}\nFAIL ${OTHER}\n`;
      const failing = (failures: string[]) => agentRun(failures, `FAIL ${FAILED}`);
      const baseReport = (results: Array<{ test: string; failsOnBase: boolean }>) => () =>
        okResult({ output: { ok: true, value: { results: results.map((r) => ({ ...r, note: "ran it" })), summary: "ran on base" } } });
      const failingFixture = () => fixtureTests({ exits: [1], output: ANSI_OUTPUT });

      it("lets the run continue and records the failures when every one also fails on base", async () => {
        const fixture = await failingFixture();
        const run = queue("TASK-V6D");
        const runner = new FakeRunner(undefined, verifySession(failing([FAILED, OTHER]), { files: FILES }));
        runner.baseBehavior = baseReport([
          { test: FAILED, failsOnBase: true },
          { test: OTHER, failsOnBase: true },
        ]);
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(await fixture.invocations()).toBe(1);
        const baseStep = stepsOf(run.id, "base-tests");
        expect(baseStep).toHaveLength(1);
        expect(baseStep[0]!.state).toBe(STEP_STATE.done);
        expect(runner.baseInputs[0]!.cwd).not.toBe(store.getRun(run.id)!.worktreePath);
        expect(runner.baseInputs[0]!.prompt).toContain(FAILED);
        expect(runner.baseInputs[0]!.prompt).toContain(store.getRun(run.id)!.baseSha!);
        expect(existsSync(runner.baseInputs[0]!.cwd)).toBe(false);
        const stored = store.latestStepOutput(run.id, "verify", STEP_STATE.done) as { testRun: unknown };
        expect(stored.testRun).toEqual({ command: fixture.command, exitCode: 1, transcript: "test-run.log", failures: [FAILED, OTHER], excerpt: `FAIL ${FAILED}` });
        const markdown = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
        expect(markdown).toContain("## Test failures compared with base");
        expect(markdown).toContain("| src/a.test.ts \\> adds numbers | already failing on base |");
      });

      it("blocks the run, with no rounds left, for a failure that does not fail on base and names it", async () => {
        const fixture = await failingFixture();
        const run = queue("TASK-V6E");
        const runner = new FakeRunner(undefined, verifySession(failing([FAILED, OTHER]), { files: FILES }));
        runner.baseBehavior = baseReport([
          { test: FAILED, failsOnBase: true },
          { test: OTHER, failsOnBase: false },
        ]);
        const finished = await engine(runner, { verify: fixture.config, review: { maxFixRounds: 0 } }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain(`not shown to fail on the base commit: ${OTHER}`);
        expect(finished!.outcome).not.toContain(`commit: ${FAILED}`);
        expect(stepsOf(run.id, "base-tests")).toHaveLength(1);
        expect(stepsOf(run.id, "evidence")).toHaveLength(0);
      });

      it("treats a test the base agent did not report on as not checked, which blocks", async () => {
        const fixture = await failingFixture();
        queue("TASK-V6F");
        const runner = new FakeRunner(undefined, verifySession(failing([FAILED]), { files: FILES }));
        const finished = await engine(runner, { verify: fixture.config, review: { maxFixRounds: 0 } }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain(FAILED);
      });

      it("blocks without a base check when a listed failure is not in the log", async () => {
        const fixture = await failingFixture();
        const run = queue("TASK-V6G");
        const runner = new FakeRunner(undefined, verifySession(failing(["src/zzz.test.ts > invented"]), { files: FILES }));
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain('"src/zzz.test.ts > invented" does not appear in the saved test log');
        expect(stepsOf(run.id, "base-tests")).toHaveLength(0);
      });

      it("blocks without a base check when the report lists no failing tests for a failed run", async () => {
        const fixture = await failingFixture();
        const run = queue("TASK-V6H");
        const runner = new FakeRunner(undefined, verifySession(failing([]), { files: FILES }));
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain("lists no failing tests");
        expect(stepsOf(run.id, "base-tests")).toHaveLength(0);
      });

      it("blocks without a base check when the report has no testRun for a failed run", async () => {
        const fixture = await failingFixture();
        const run = queue("TASK-V6N");
        const runner = new FakeRunner(undefined, verifySession(report(), { files: FILES }));
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain("lists no failing tests");
        expect(stepsOf(run.id, "base-tests")).toHaveLength(0);
      });

      it("blocks when the base agent asked a question instead of reporting", async () => {
        const fixture = await failingFixture();
        queue("TASK-V6J");
        const runner = new FakeRunner(undefined, verifySession(failing([FAILED]), { files: FILES }));
        runner.baseBehavior = () => okResult({ output: { ok: true, value: { results: [], summary: "" } } });
        const orig = runner.run.bind(runner);
        runner.run = (async (input: SessionRunInput) => {
          if (input.step === "base-tests") await askOperator(input, "which runner?");
          return orig(input);
        }) as never;
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain("asked a question");
      });

      it("gives the base session limits no larger than the small-agent caps", async () => {
        const fixture = await failingFixture();
        queue("TASK-V6K");
        const runner = new FakeRunner(undefined, verifySession(failing([FAILED]), { files: FILES }));
        runner.baseBehavior = baseReport([{ test: FAILED, failsOnBase: true }]);
        await engine(runner, { verify: fixture.config }).processNext();
        expect(runner.baseInputs[0]!.limits.maxTurns).toBeLessThanOrEqual(40);
        expect(runner.baseInputs[0]!.limits.wallClockMs).toBeLessThanOrEqual(20 * 60_000);
      });

      it("blocks and records the failed step when the base session fails", async () => {
        const fixture = await failingFixture();
        const run = queue("TASK-V6I");
        const runner = new FakeRunner(undefined, verifySession(failing([FAILED]), { files: FILES }));
        runner.baseBehavior = () => okResult({ output: { ok: false, kind: "missing", message: "no output" } });
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain("could not rerun the failing tests on the base commit");
        expect(stepsOf(run.id, "base-tests")[0]!.state).toBe(STEP_STATE.failed);
      });
    });

    describe("interruption, resume and reuse", () => {
      const asksOnce = () => {
        let calls = 0;
        return async (input: SessionRunInput) => {
          if (++calls === 1) {
            await askOperator(input, "Which user should I log in as?");
            return okResult({ sessionId: "sess-vask", resultText: "waiting" });
          }
          return verifySession(report(), { files: FILES })(input);
        };
      };
      const answer = async (eng: RunEngine, runId: number) => {
        await eng.reply(runId, "Use admin.");
        eng.start();
        await eng.idle();
      };

      it("leaves the test-run row interrupted when the engine stops during the command, starts no agent and runs the command again after a restart", async () => {
        const fixture = await fixtureTests({ hangFirst: true });
        const run = queue("TASK-V7I");
        const first = new FakeRunner(undefined, verifySession(report(), { files: FILES }));
        const eng = engine(first, { verify: fixture.config });
        const processing = eng.processNext();
        for (let i = 0; i < 400 && (await fixture.invocations()) === 0; i++) await new Promise((r) => setTimeout(r, 25));
        expect(await fixture.invocations()).toBe(1);
        await eng.stop();
        await processing;

        expect(first.verifyInputs).toHaveLength(0);
        expect(stepsOf(run.id, "test-run").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
        expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
        expect(stepsOf(run.id, "evidence")).toHaveLength(0);

        const second = new FakeRunner(undefined, verifySession(report(), { files: FILES }));
        const finished = await engine(second, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(await fixture.invocations()).toBe(2);
        expect(stepsOf(run.id, "test-run").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
        expect(await testLog(run.id, "test-run-2.log")).toContain("all green");
      });

      it("reuses the complete result when Verify asks a question and is resumed after the reply", async () => {
        const fixture = await fixtureTests();
        const run = queue("TASK-V8");
        const runner = new FakeRunner(undefined, asksOnce());
        const eng = engine(runner, { verify: fixture.config });
        await eng.processNext();
        expect(await fixture.invocations()).toBe(1);
        await answer(eng, run.id);

        expect(runner.verifyInputs).toHaveLength(2);
        expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
        expect(await fixture.invocations()).toBe(1);
        expect(stepsOf(run.id, "test-run")).toHaveLength(1);
        expect(existsSync(join(evidenceOutputDir(home, run.id), "test-run-2.log"))).toBe(false);
      });

      it("runs the command again, under a new log name that leaves the first log in place, when HEAD moved between attempts", async () => {
        const fixture = await fixtureTests();
        const run = queue("TASK-V8H");
        const runner = new FakeRunner(undefined, asksOnce());
        const eng = engine(runner, { verify: fixture.config });
        await eng.processNext();
        const worktree = store.getRun(run.id)!.worktreePath!;
        const firstLog = await testLog(run.id);
        await gitIn(worktree, "commit", "-q", "--allow-empty", "-m", "moved");
        await answer(eng, run.id);

        expect(await fixture.invocations()).toBe(2);
        expect(stepsOf(run.id, "test-run").map((s) => s.state)).toEqual([STEP_STATE.done, STEP_STATE.done]);
        expect(await testLog(run.id)).toBe(firstLog);
        expect(await testLog(run.id, "test-run-2.log")).toContain("all green");
      });

      it("runs the command again when the configured command changed between attempts", async () => {
        const first = await fixtureTests();
        const run = queue("TASK-V8C");
        const runner = new FakeRunner(undefined, asksOnce());
        await engine(runner, { verify: first.config }).processNext();
        const changed = await fixtureTests({ name: "changed" });
        await answer(engine(runner, { verify: changed.config }), run.id);

        expect(await first.invocations()).toBe(1);
        expect(await changed.invocations()).toBe(1);
        expect(stepsOf(run.id, "test-run").map((s) => s.state)).toEqual([STEP_STATE.done, STEP_STATE.done]);
        expect(await testLog(run.id)).toContain(first.command);
        expect(await testLog(run.id, "test-run-2.log")).toContain(changed.command);
      });

      it("runs the command again when the log changed since factory wrote it", async () => {
        const fixture = await fixtureTests();
        const run = queue("TASK-V8T");
        const runner = new FakeRunner(undefined, asksOnce());
        const eng = engine(runner, { verify: fixture.config });
        await eng.processNext();
        await writeFile(join(evidenceOutputDir(home, run.id), "test-run.log"), "edited\n");
        await answer(eng, run.id);
        expect(await fixture.invocations()).toBe(2);
        expect(await testLog(run.id)).toBe("edited\n");
        expect(await testLog(run.id, "test-run-2.log")).toContain("all green");
      });

      it("runs the command again in a fresh round, with its log in that round's evidence folder", async () => {
        const fixture = await fixtureTests();
        const run = queue("TASK-V9R");
        const runner = new FakeRunner(undefined, verifySession(report(), { files: FILES }));
        const eng = engine(runner, { verify: fixture.config });
        await eng.processNext();
        expect(await fixture.invocations()).toBe(1);

        expect(eng.startRound(run.id, "verify")).toBe(2);
        const finished = await eng.processNext();
        expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
        expect(await fixture.invocations()).toBe(2);
        expect(store.listSteps(run.id, 2).map((s) => s.role)).toEqual(["sync", "verify", "test-run", "review", "evidence"]);
        expect(await readFile(join(evidenceOutputDir(home, run.id, 2), "test-run.log"), "utf8")).toContain("all green");
        expect(await testLog(run.id)).toContain("all green");
        expect(runner.verifyInputs[1]!.prompt).toContain(evidenceOutputDir(home, run.id, 2));
      });
    });

    describe("a verify session that tampers", () => {
      it("blocks the run when Verify overwrites factory's log, with no way to resubmit, and publishes no report", async () => {
        const fixture = await fixtureTests();
        const run = queue("TASK-V10");
        const runner = new FakeRunner(
          undefined,
          verifySession(report({ testRun: { command: "forged", exitCode: 0, transcript: "mine.log" } }), {
            files: { ...FILES, "mine.log": "$ x\nok\n\n[exit code: 0] [duration: 1 ms]\n" },
            act: async (_input, dir) => writeFile(join(dir, "test-run.log"), "rewritten\n"),
          }),
        );
        const finished = await engine(runner, { verify: fixture.config }).processNext();
        expect(finished!.state).toBe(RUN_STATE.blocked);
        expect(finished!.outcome).toContain("the factory test log test-run.log changed during the verify step");
        expect(finished!.outcome).toContain("cannot be corrected by resubmitting");
        expect(store.getStepOutput(stepsOf(run.id, "verify")[0]!.id)).toBeUndefined();
        expect(submissionEvents(run.id).map((e) => [e.outcome, e.correctable])).toEqual([["rejected", false]]);
      });

      it("refuses a save_check log named like the factory log", async () => {
        const fixture = await fixtureTests();
        queue("TASK-V10S");
        let refusal: unknown;
        const runner = new FakeRunner(
          undefined,
          verifySession(report(), {
            files: FILES,
            act: async (input, dir) => {
              refusal = await saveCheck("echo hi", "test-run.log", { cwd: input.cwd, evidenceDir: dir, refuseExisting: true }).catch((err: unknown) => err);
            },
          }),
        );
        await engine(runner, { verify: fixture.config }).processNext();
        expect(refusal).toBeInstanceOf(SaveCheckError);
      });
    });
  });

  it("blocks the run when the session ends without submitting, saves nothing and skips evidence", async () => {
    const run = queue("TASK-V7");
    const runner = new FakeRunner(undefined, () =>
      okResult({ output: { ok: false, kind: "schema_mismatch", message: "criteria is required" } }),
    );
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toContain("the verify session ended without an accepted report: it never called submit_report");
    expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
    expect(store.latestStepOutput(run.id, "verify", STEP_STATE.failed)).toBeUndefined();
    expect(stepsOf(run.id, "evidence")).toHaveLength(0);
  });

  it("blocks the run when the session returns no structured output at all", async () => {
    queue("TASK-V7B");
    const finished = await engine(new FakeRunner(undefined, () => okResult())).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toContain("never called submit_report");
  });

  it("blocks before the session when the run budget is already spent", async () => {
    const run = queue("TASK-V8");
    const runner = new FakeRunner((input) => {
      store.updateStep(input.stepId, { costUsd: 20 });
      return okResult();
    }, verifySession());
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toBe("run budget of $10 is spent");
    expect(runner.verifyInputs).toHaveLength(0);
    expect(lastComment()).toContain("blocked: verify");
    expect(stepsOf(run.id, "evidence")).toHaveLength(0);
  });

  it("blocks on a limit result of the verify session like any other step", async () => {
    const run = queue("TASK-V8B");
    const runner = new FakeRunner(undefined, () => okResult({ exitSubtype: "error_max_turns", isError: true }));
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(lastComment()).toContain("max turns");
    expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
  });

  describe("questions", () => {
    const askThenReport = () => {
      let calls = 0;
      return async (input: SessionRunInput) => {
        calls += 1;
        if (calls === 1) {
          await askOperator(input, "Which user should I log in as?");
          return okResult({ sessionId: "sess-vask", resultText: "waiting" });
        }
        return verifySession()(input);
      };
    };

    it("stops at an asked verify step, takes a reply for it and resumes the same session", async () => {
      const run = queueApproved("TASK-V9");
      const runner = new FakeRunner(undefined, askThenReport());
      const eng = engine(runner);
      const waiting = await eng.processNext();

      expect(waiting!.state).toBe(RUN_STATE.awaitingHuman);
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.asked]);
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
      expect(lastComment()).toBe(`executor: factory\nrun: ${run.id}\nquestion: Which user should I log in as?`);
      expect(replyableQuestions(store, store.getRun(run.id)!)).toHaveLength(1);
      expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);

      await eng.reply(run.id, "Use admin.");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.verify);
      expect(replyableQuestions(store, store.getRun(run.id)!)).toEqual([]);
      eng.start();
      await eng.idle();

      expect(runner.inputs).toHaveLength(1);
      expect(runner.verifyInputs).toHaveLength(2);
      expect(runner.verifyInputs[1]!.resumeSessionId).toBe("sess-vask");
      expect(runner.verifyInputs[1]!.prompt).toBe("The operator replied to your question:\n\nUse admin.");
      expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.asked, STEP_STATE.done]);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
      expect(stepsOf(run.id, "evidence")[0]!.state).toBe(STEP_STATE.done);
      expect(judgedOf(run.id).map((r) => r.result)).toEqual(["pass", "pass"]);
    });

    it("tells a resumed session about the restarted dev server's new URL", async () => {
      const run = queue("TASK-V9B");
      const runner = new FakeRunner(undefined, askThenReport());
      const eng = engine(runner, { verify: { app: { start: DEV_SERVER_START, url: DEV_SERVER_URL } } });
      await eng.processNext();
      await eng.reply(run.id, "Use admin.");
      eng.start();
      await eng.idle();
      const resumed = runner.verifyInputs[1]!.prompt;
      expect(resumed).toContain("The operator replied to your question:\n\nUse admin.");
      expect(resumed).toMatch(/Factory restarted the dev server and it is now at http:\/\/127\.0\.0\.1:\d+\//);
    });

    it("replyableQuestions answers for the asked verify step and for nothing once it has failed", async () => {
      const run = queue("TASK-V9C");
      await engine(new FakeRunner(undefined, askThenReport())).processNext();
      const asked = stepsOf(run.id, "verify")[0]!;
      expect(replyableQuestions(store, store.getRun(run.id)!).map((q) => q.stepId)).toEqual([asked.id]);
      store.updateStep(asked.id, { state: STEP_STATE.failed });
      expect(replyableQuestions(store, store.getRun(run.id)!)).toEqual([]);
    });
  });

  it("resumes a verify step cut short by a restart, with its session and an interruption note", async () => {
    const run = queue("TASK-V10");
    await engine(
      new FakeRunner(undefined, () => {
        throw new Error("placeholder");
      }),
    ).processNext();
    const stepId = stepsOf(run.id, "verify")[0]!.id;
    store.updateRun(run.id, { state: RUN_STATE.verify, outcome: undefined });
    store.updateStep(stepId, { state: STEP_STATE.running, sessionId: "sess-prev", error: undefined });

    const runner = new FakeRunner(undefined, verifySession());
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(0);
    expect(runner.verifyInputs).toHaveLength(1);
    expect(runner.verifyInputs[0]!.resumeSessionId).toBe("sess-prev");
    expect(runner.verifyInputs[0]!.prompt).toBe(INTERRUPTED_NOTE);
    expect(stepsOf(run.id, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
  });

  it("does not rerun a finished verify session when only the evidence step was cut short", async () => {
    const run = queue("TASK-V10B");
    const first = new FakeRunner(undefined, verifySession());
    await engine(first).processNext();
    const evidence = stepsOf(run.id, "evidence")[0]!;
    store.updateStep(evidence.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    const second = new FakeRunner();
    expect((await engine(second).processNext())!.state).toBe(RUN_STATE.awaitingHuman);
    expect(second.inputs).toHaveLength(0);
    expect(second.verifyInputs).toHaveLength(0);
  });

  describe("baseline and failed sessions", () => {
    const editApp = (text = "v2\n") => (input: SessionRunInput) => writeFile(join(input.cwd, "app.txt"), text);

    it("compares every attempt with the baseline of the first: an edit before a restart is still caught", async () => {
      const run = queue("TASK-V12");
      let markStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const first = new FakeRunner(implementWithCommit, async (input) => {
        await editApp()(input);
        markStarted();
        await new Promise<void>((resolve) => input.signal!.addEventListener("abort", () => resolve()));
        return okResult({ exitSubtype: "factory_aborted", isError: true, error: "session aborted by factory" });
      });
      const eng = engine(first);
      eng.start();
      await started;
      await eng.stop();
      expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.interrupted);

      const second = new FakeRunner(implementWithCommit, verifySession());
      const finished = await engine(second).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("verify changed the worktree");
      expect(finished!.outcome).toContain("app.txt");
      expect(stepsOf(run.id, "evidence")).toHaveLength(0);
    });

    it("stores the baseline once per run and reuses it for later attempts", async () => {
      const run = queue("TASK-V12B");
      await engine(new FakeRunner(implementWithCommit, () => { throw new Error("first attempt fails"); })).processNext();
      const baselines = () => store.listEvents({ projectId: project.id }).filter((e) => e.kind === "run.verifyBaseline");
      expect(baselines()).toHaveLength(1);
      store.updateRun(run.id, { state: RUN_STATE.verify, outcome: undefined });
      store.createStep({ runId: run.id, role: "verify", state: STEP_STATE.interrupted });
      await engine(new FakeRunner(implementWithCommit, verifySession())).processNext();
      expect(baselines()).toHaveLength(1);
    });

    it("lists the changed paths next to the reason when the session fails", async () => {
      const run = queue("TASK-V12C");
      const runner = new FakeRunner(implementWithCommit, async (input) => {
        await editApp()(input);
        throw new Error("session crashed");
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("session crashed; verify changed the worktree");
      expect(finished!.outcome).toContain("app.txt");
      expect(stepsOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
    });

    it("lists the changed paths next to a limit reason", async () => {
      queue("TASK-V12D");
      const runner = new FakeRunner(implementWithCommit, async (input) => {
        await editApp()(input);
        return okResult({ exitSubtype: "error_max_turns", isError: true });
      });
      const finished = await engine(runner).processNext();
      expect(finished!.outcome).toContain("max turns");
      expect(finished!.outcome).toContain("app.txt");
    });

    it("blocks on the changed paths, not on the missing report, when the session changed the worktree and submitted nothing", async () => {
      queue("TASK-V12E");
      const runner = new FakeRunner(implementWithCommit, async (input) => {
        await editApp()(input);
        return okResult({ output: { ok: false, kind: "invalid_json", message: "not json" } });
      });
      const finished = await engine(runner).processNext();
      expect(finished!.outcome).toContain("verify changed the worktree");
      expect(finished!.outcome).toContain("app.txt");
    });

    it("reverts a task file edit made in a session that then failed, and comments on it", async () => {
      queue("TASK-V12F");
      const runner = new FakeRunner(implementWithCommit, async (input) => {
        await mkdir(join(input.cwd, "backlog/tasks"), { recursive: true });
        await writeFile(join(input.cwd, "backlog/tasks/task-9 - X.md"), "edit\n");
        throw new Error("session crashed");
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(existsSync(join(finished!.worktreePath!, "backlog/tasks/task-9 - X.md"))).toBe(false);
      expect(backlog.comments.some((c) => c.text.includes("reverted: changes the agent made under the backlog folder"))).toBe(true);
    });

    it("says the changes may come from the agent, the test rerun or the dev server", async () => {
      queue("TASK-V12G");
      const finished = await engine(new FakeRunner(implementWithCommit, verifySession(report(), { act: editApp() }))).processNext();
      expect(finished!.outcome).toContain("may come from the agent, the test rerun or the dev server");
    });

    it("takes the baseline after the dev server is ready, so files it writes at startup do not block the run", async () => {
      const start = `${NODE} -e "require('fs').writeFileSync('server-state.txt','up'); require('http').createServer((q,r)=>r.end('ok')).listen({port},'127.0.0.1')"`;
      queue("TASK-V12H");
      const runner = new FakeRunner(implementWithCommit, verifySession());
      const finished = await engine(runner, { verify: { app: { start, url: DEV_SERVER_URL } } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("stops the dev server when the worktree check blocks the run", async () => {
      queue("TASK-V12I");
      let urlSeen = "";
      const runner = new FakeRunner(
        implementWithCommit,
        verifySession(report(), {
          act: async (input) => {
            urlSeen = URL_IN_PROMPT.exec(input.prompt)![0];
            await editApp()(input);
          },
        }),
      );
      const finished = await engine(runner, { verify: { app: { start: DEV_SERVER_START, url: DEV_SERVER_URL } } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(await isUp(urlSeen)).toBe(false);
    });

    it("stops the dev server when the session asks a question", async () => {
      queue("TASK-V12J");
      let urlSeen = "";
      const runner = new FakeRunner(undefined, async (input) => {
        urlSeen = URL_IN_PROMPT.exec(input.prompt)![0];
        await askOperator(input, "Which user?");
        return okResult({ sessionId: "sess-vask" });
      });
      const finished = await engine(runner, { verify: { app: { start: DEV_SERVER_START, url: DEV_SERVER_URL } } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(await isUp(urlSeen)).toBe(false);
    });

    it("names the base commit in the verify prompt", async () => {
      queue("TASK-V12K");
      const runner = new FakeRunner(undefined, verifySession());
      const finished = await engine(runner).processNext();
      expect(runner.verifyInputs[0]!.prompt).toContain(`## Diff against the base commit ${finished!.baseSha}`);
    });
  });

  describe("MCP servers", () => {
    const MCP_SERVERS = {
      "chrome-devtools": { command: "chrome-mcp" },
      slack: { type: "http", url: "http://slack.example/mcp" },
      db: { command: "db-mcp" },
    };
    let homeDir: string;
    beforeEach(async () => {
      homeDir = join(home, "fake-user-home");
      await mkdir(homeDir, { recursive: true });
    });

    it("gives each step the servers its config allows, besides factory's own", async () => {
      await writeFile(join(repo, ".mcp.json"), JSON.stringify({ mcpServers: MCP_SERVERS }));
      queue("TASK-V11");
      const runner = new FakeRunner(undefined, verifySession());
      const steps = { implement: { mcp: { allow: ["*"], deny: ["slack"] } }, verify: { mcp: { allow: ["chrome-devtools"] } } };
      await engine(runner, { steps }, undefined, undefined, { homeDir }).processNext();
      expect(Object.keys(runner.inputs[0]!.mcpServers ?? {}).sort()).toEqual(["chrome-devtools", "db", OPERATOR_QUESTION_SERVER]);
      expect(Object.keys(runner.verifyInputs[0]!.mcpServers ?? {}).sort()).toEqual(["chrome-devtools", OPERATOR_QUESTION_SERVER]);
      expect(runner.verifyInputs[0]!.mcpServers?.["chrome-devtools"]).toEqual({ type: "stdio", command: "chrome-mcp" });
    });

    it("finds a server in the user's file for the project's main checkout", async () => {
      await writeFile(join(homeDir, ".claude.json"), JSON.stringify({ projects: { [repo]: { mcpServers: MCP_SERVERS } } }));
      queue("TASK-V11B");
      const runner = new FakeRunner(undefined, verifySession());
      await engine(runner, { steps: { verify: { mcp: { allow: ["slack"] } } } }, undefined, undefined, { homeDir }).processNext();
      expect(runner.verifyInputs[0]!.mcpServers?.["slack"]).toEqual({ type: "http", url: "http://slack.example/mcp" });
      expect(Object.keys(runner.inputs[0]!.mcpServers ?? {})).toEqual([OPERATOR_QUESTION_SERVER]);
    });

    it.each(["implement", "verify"])("blocks the %s step, naming the server, when an allowed name is not found", async (role) => {
      await writeFile(join(repo, ".mcp.json"), JSON.stringify({ mcpServers: MCP_SERVERS }));
      const run = queue("TASK-V11C");
      const runner = new FakeRunner(undefined, verifySession());
      const finished = await engine(runner, { steps: { [role]: { mcp: { allow: ["db", "ghost"] } } } }, undefined, undefined, {
        homeDir,
      }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toBe(`MCP server "ghost" allowed for the ${role} step was not found in .mcp.json or ~/.claude.json`);
      expect(lastComment()).toContain(`blocked: ${role}`);
      expect(runner.verifyInputs).toHaveLength(0);
      if (role === "implement") expect(runner.inputs).toHaveLength(0);
      expect(stepsOf(run.id, role)[0]!.state).toBe(STEP_STATE.failed);
    });

    it("blocks the step with the file's name when a discovery file is not valid JSON", async () => {
      await writeFile(join(repo, ".mcp.json"), "{ nope");
      queue("TASK-V11D");
      const finished = await engine(new FakeRunner(), { steps: { implement: { mcp: { allow: ["db"] } } } }, undefined, undefined, {
        homeDir,
      }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain(".mcp.json is not valid JSON");
    });

    it("lets deny remove a server for the verify step", async () => {
      await writeFile(join(repo, ".mcp.json"), JSON.stringify({ mcpServers: MCP_SERVERS }));
      queue("TASK-V11E");
      const runner = new FakeRunner(undefined, verifySession());
      await engine(runner, { steps: { verify: { mcp: { allow: ["*"], deny: ["slack", "db"] } } } }, undefined, undefined, { homeDir }).processNext();
      expect(Object.keys(runner.verifyInputs[0]!.mcpServers ?? {}).sort()).toEqual(["chrome-devtools", OPERATOR_QUESTION_SERVER]);
    });

    it("blocks the step with the reason when an allowed server is defined but invalid, not 'not found'", async () => {
      await writeFile(join(repo, ".mcp.json"), JSON.stringify({ mcpServers: { broken: { type: "http" } } }));
      queue("TASK-V11F");
      const runner = new FakeRunner(undefined, verifySession());
      const finished = await engine(runner, { steps: { verify: { mcp: { allow: ["broken"] } } } }, undefined, undefined, { homeDir }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toBe('MCP server "broken" allowed for the verify step is defined but invalid (a http server needs a url)');
    });
  });
});

describe("review step", () => {
  const reviewResult = (value: unknown, overrides: Partial<SessionResult> = {}) => () =>
    okResult({ sessionId: "sess-review", output: { ok: true, value }, ...overrides });
  const blockingReview = { review: "## Review\nCriterion 2 is not met.", blocking: true, summary: "Criterion 2 is not met." };
  const implementWithCommit = async (input: SessionRunInput) => {
    await writeFile(join(input.cwd, "app.txt"), "v1\n");
    await gitIn(input.cwd, "add", "-A");
    await gitIn(input.cwd, "commit", "-q", "-m", "work");
    return okResult();
  };
  const stepsOf = (runId: number, role: string) => store.listSteps(runId).filter((s) => s.role === role);

  it("gives the reviewer the task, plan, diff and verify results, and only read-only tools with no MCP servers", async () => {
    savePlanOutput(queue("TASK-R1").id, "- check the thing");
    const runner = new FakeRunner(implementWithCommit);
    await engine(runner).processNext();

    expect(runner.reviewInputs).toHaveLength(1);
    const input = runner.reviewInputs[0]!;
    expect(input.step).toBe("review");
    expect(input.tools).toEqual(["Read", "Grep", "Glob"]);
    expect(input.mcpServers ?? {}).toEqual({});
    expect(input.preToolUseHooks).toBeUndefined();
    expect(input.model).toBe(modelsSchema.parse({}).review);
    expect(input.model).not.toBe(runner.inputs[0]!.model);
    expect(input.cwd).toBe(runner.inputs[0]!.cwd);
    expect(input.prompt).toContain("It works");
    expect(input.prompt).toContain("Docs updated");
    expect(input.prompt).toContain("check the thing");
    expect(input.prompt).toContain("+v1");
    expect(input.prompt).toContain("verified");
    expect(input.prompt).toContain("CLAUDE.md");
  });

  it("saves the review on the step row and appends its summary and flag to the task notes", async () => {
    const run = queue("TASK-R2");
    const runner = new FakeRunner(implementWithCommit, undefined, reviewResult(blockingReview));
    const finished = await engine(runner, { review: { maxFixRounds: 0 } }).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    const review = stepsOf(run.id, "review")[0]!;
    expect(review).toMatchObject({ state: STEP_STATE.done, model: modelsSchema.parse({}).review });
    expect(store.latestStepOutput(run.id, "review", STEP_STATE.done)).toEqual(blockingReview);
    const note = backlog.notes.find((n) => n.text.startsWith(`Review of run ${run.id}`))!;
    expect(note.text).toBe(`Review of run ${run.id} by ${modelsSchema.parse({}).review}: blocks merging\nCriterion 2 is not met.`);
    expect(stepsOf(run.id, "evidence")[0]!.state).toBe(STEP_STATE.done);
  });

  it("says nothing blocks merging when the flag is false", async () => {
    const run = queue("TASK-R3");
    await engine(new FakeRunner()).processNext();
    expect(backlog.notes.some((n) => n.text.startsWith(`Review of run ${run.id}`) && n.text.includes("nothing blocks merging"))).toBe(true);
  });

  it("blocks the run before any session when equal models get past config validation", async () => {
    const run = queue("TASK-R4");
    const runner = new FakeRunner();
    const finished = await new RunEngine({
      store,
      runner,
      factoryHome: home,
      factoryVersion: VERSION,
      env: process.env,
      webPort: () => TEST_WEB_PORT,
      budgets: budgetsSchema.parse({}),
      models: { implement: "opus", review: " Opus " },
      resolveProject: async () => ({ path: repo, config: testConfig(), backlogDir: "backlog", backlog }),
    }).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toContain("same as the implement model");
    expect(runner.reviewInputs).toHaveLength(0);
    expect(stepsOf(run.id, "evidence")).toHaveLength(0);
  });

  it("blocks the run when the review session changes the worktree", async () => {
    queue("TASK-R5");
    const runner = new FakeRunner(implementWithCommit, undefined, async (input) => {
      await writeFile(join(input.cwd, "planted.txt"), "x\n");
      return cleanReviewResult();
    });
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toContain("planted.txt");
    expect(store.listSteps(finished!.id).filter((s) => s.role === "evidence")).toHaveLength(0);
  });

  it("blocks the run when the review is missing, invalid or the session fails", async () => {
    queue("TASK-R6");
    const missing = await engine(new FakeRunner(undefined, undefined, () => okResult())).processNext();
    expect(missing!.state).toBe(RUN_STATE.blocked);
    expect(missing!.outcome).toContain("did not return a valid review");

    queue("TASK-R7");
    const failed = await engine(
      new FakeRunner(undefined, undefined, () => okResult({ isError: true, exitSubtype: "error_during_execution", error: "boom" })),
    ).processNext();
    expect(failed!.state).toBe(RUN_STATE.blocked);
    expect(failed!.outcome).toBe("boom");
  });

  it("does not rerun a finished review when the evidence step was cut short", async () => {
    const run = queue("TASK-R8");
    await engine(new FakeRunner()).processNext();
    const evidence = stepsOf(run.id, "evidence")[0]!;
    store.updateStep(evidence.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    const second = new FakeRunner();
    await engine(second).processNext();
    expect(second.reviewInputs).toHaveLength(0);
    expect(stepsOf(run.id, "review")).toHaveLength(1);
  });

  it("sends only the stopped-by note when a review blocked on a limit is resumed", async () => {
    const run = queue("TASK-R9B");
    const blockedRunner = new FakeRunner(undefined, undefined, () => okResult({ sessionId: "sess-rev", exitSubtype: "factory_max_turns", limitHit: "turns", isError: true }));
    const first = engine(blockedRunner);
    expect((await first.processNext())!.state).toBe(RUN_STATE.blocked);
    const failedReview = stepsOf(run.id, "review").find((st) => st.state === STEP_STATE.failed)!;
    store.updateStep(failedReview.id, { exitSubtype: "error_max_turns" });
    await first.resumeRun(run.id, "web", { turns: 99 });
    const second = new FakeRunner();
    expect((await engine(second).processNext())!.state).toBe(RUN_STATE.awaitingHuman);
    expect(second.reviewInputs[0]!.resumeSessionId).toBe("sess-rev");
    expect(second.reviewInputs[0]!.prompt).toBe(limitResumeNote("turn limit"));
  });

  it("reruns an interrupted review with a note", async () => {
    const run = queue("TASK-R9");
    await engine(new FakeRunner()).processNext();
    const review = stepsOf(run.id, "review")[0]!;
    store.updateStep(review.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.review });
    const second = new FakeRunner();
    const finished = await engine(second).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(second.reviewInputs).toHaveLength(1);
    expect(second.reviewInputs[0]!.prompt).toContain(INTERRUPTED_NOTE);
  });
});

describe("rounds", () => {
  /** A verify session that saves one file in its round's evidence folder and cites it. */
  const verifyWithFile = (label: string) => async (input: SessionRunInput) => {
    const step = store.getStep(input.stepId)!;
    const dir = evidenceOutputDir(home, step.runId, step.round);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "check.log"), `${label}\n`);
    return okResult({
      sessionId: `sess-verify-${label}`,
      output: {
        ok: true,
        value: {
          writeUp: `write-up ${label}`,
          driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [],
          criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["check.log"], note: label }],
          checks: [],
        },
      },
    });
  };
  const verifyLabels = ["one", "two"];
  const runner = () => {
    let n = 0;
    return new FakeRunner(undefined, (input) => verifyWithFile(verifyLabels[n++] ?? "more")(input));
  };
  const stepsOf = (runId: number, round: number, role: string) => store.listSteps(runId, round).filter((s) => s.role === role);
  const evidenceRoot = (runId: number) => evidenceOutputDir(home, runId);

  it("starts round 2 from verify: verify, review and evidence rerun, implement does not, and each round keeps its own evidence", async () => {
    const run = queue("TASK-R1");
    const fake = runner();
    const eng = engine(fake);
    await eng.processNext();
    expect(store.getRun(run.id)!.round).toBe(1);
    expect(store.listSteps(run.id).every((s) => s.round === 1)).toBe(true);

    expect(eng.startRound(run.id, "verify")).toBe(2);
    expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.verify });
    const finished = await eng.processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(fake.inputs).toHaveLength(1);
    expect(fake.verifyInputs).toHaveLength(2);
    expect(fake.reviewInputs).toHaveLength(2);
    expect(fake.verifyInputs[1]!.prompt).toContain(evidenceOutputDir(home, run.id, 2));
    expect(stepsOf(run.id, 2, "verify")).toHaveLength(1);
    expect(stepsOf(run.id, 2, "review")).toHaveLength(1);
    expect(stepsOf(run.id, 2, "evidence")).toHaveLength(1);
    expect(stepsOf(run.id, 2, "implement")).toHaveLength(0);
    expect(stepsOf(run.id, 1, "claim")).toHaveLength(1);
    expect(store.listSteps(run.id, 2).map((s) => s.role)).toEqual(["sync", "verify", "review", "evidence"]);

    // Round 1 files stay in the evidence folder; round 2 files are under round-2/.
    const root = evidenceRoot(run.id);
    expect(await readFile(join(root, "check.log"), "utf8")).toBe("one\n");
    expect(await readFile(join(root, "round-2", "check.log"), "utf8")).toBe("two\n");
    // The evidence folder's evidence.md is the final round's bundle; round 1's is kept beside it.
    expect(await readFile(join(root, "round-1-evidence.md"), "utf8")).toContain("write-up one");
    const bundle = await readFile(join(root, "evidence.md"), "utf8");
    expect(bundle).toContain("write-up two");
    expect(bundle).toContain("[round-2/check.log](round-2/check.log)");
    expect(bundle).toContain("[Round 1](round-1-evidence.md)");
    const second = await readFile(join(root, "round-2", "evidence.md"), "utf8");
    expect(second).toContain("write-up two");
    expect(second).not.toContain("write-up one");
    expect(second).toContain("(check.log)");
    expect(existsSync(join(root, "factory", "git-log.txt"))).toBe(true);
    expect(existsSync(join(root, "round-2", "factory", "git-log.txt"))).toBe(true);
    // Stored results point at the file relative to the evidence folder, so the web app can open them.
    expect(judgedOf(run.id, 2).find((r) => r.kind === "ac")!.artifacts).toEqual(["check.log"]);
  });

  it("scopes the verify baseline and the evidence notes to the round", async () => {
    const run = queue("TASK-R2");
    const eng = engine(runner());
    await eng.processNext();
    eng.startRound(run.id, "verify");
    await eng.processNext();

    const events = store.listEvents({ projectId: project.id, taskId: "TASK-R2" });
    const baselines = events.filter((e) => e.kind === "run.verifyBaseline").map((e) => (e.payload as { round: number }).round);
    expect([...baselines].sort()).toEqual([1, 2]);
    expect(backlog.notes.filter((n) => n.text.startsWith(`Evidence for run ${run.id}`))).toHaveLength(2);
    // The evidence step ran in round 1 and again in round 2.
    expect(store.listSteps(run.id).filter((s) => s.role === "evidence" && s.state === STEP_STATE.done).map((s) => s.round)).toEqual([1, 2]);
  });

  it("takes the verify report and results from the current round only", async () => {
    const run = queue("TASK-R3");
    const eng = engine(runner());
    await eng.processNext();
    expect(judgedOf(run.id, 1).find((r) => r.kind === "ac")!.note).toContain("one");
    eng.startRound(run.id, "verify");
    await eng.processNext();
    expect(judgedOf(run.id, 2).find((r) => r.kind === "ac")!.note).toContain("two");
  });

  it("resumes after a restart in round 2 without redoing round 1 or the finished verify", async () => {
    const run = queue("TASK-R4");
    const first = engine(runner());
    await first.processNext();
    first.startRound(run.id, "verify");

    // Round 2: verify finishes, then the engine stops during review (as a factoryd shutdown does).
    let interrupted: RunEngine | undefined;
    const stopping = new FakeRunner(undefined, verifyWithFile("two"), async () => {
      await interrupted!.stop();
      return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
    });
    interrupted = engine(stopping);
    await interrupted.processNext();
    expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.review });
    expect(stepsOf(run.id, 2, "verify").map((s) => s.state)).toEqual([STEP_STATE.done]);
    expect(stepsOf(run.id, 2, "review").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
    const stepCountBefore = store.listSteps(run.id).length;

    // A new engine process picks the run up in round 2.
    const after = new FakeRunner();
    const finished = await engine(after).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(after.inputs).toHaveLength(0);
    expect(after.verifyInputs).toHaveLength(0);
    expect(after.reviewInputs).toHaveLength(1);
    expect(after.reviewInputs[0]!.prompt).toContain(INTERRUPTED_NOTE);
    expect(stepsOf(run.id, 2, "review").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    expect(stepsOf(run.id, 2, "evidence").map((s) => s.state)).toEqual([STEP_STATE.done]);
    // Round 1 is untouched and nothing from setup or round 1 was rerun.
    expect(store.listSteps(run.id).length).toBe(stepCountBefore + 2);
    expect(store.listSteps(run.id, 1).map((s) => s.role)).toEqual(
      ["claim", "worktree", "prepare", "implement", "sync", "verify", "review", "evidence"],
    );
    expect(store.listSteps(run.id, 1).every((s) => s.state === STEP_STATE.done)).toBe(true);
  });

  it("counts interrupted attempts per round", async () => {
    const run = queue("TASK-R5");
    const eng = engine(runner());
    await eng.processNext();
    // Round 1's review used up attempts; round 2 starts with a fresh count.
    for (let i = 0; i < MAX_STEP_ATTEMPTS; i++) store.createStep({ runId: run.id, role: "review", state: STEP_STATE.interrupted });
    eng.startRound(run.id, "verify");
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(stepsOf(run.id, 2, "review").map((s) => s.state)).toEqual([STEP_STATE.done]);
  });

  it("refuses a round from an unsupported role, a missing or unstartable run, a run with an open question and a stopping engine", async () => {
    const run = queue("TASK-R6");
    const eng = engine(new FakeRunner());
    const code = (fn: () => unknown) => {
      try {
        fn();
      } catch (err) {
        expect(err).toBeInstanceOf(RoundError);
        return (err as RoundError).code;
      }
      return "no error";
    };
    expect(code(() => eng.startRound(run.id, "nonsense"))).toBe("bad-role");
    expect(code(() => eng.startRound(9999, "verify"))).toBe("not-found");
    expect(code(() => eng.startRound(run.id, "verify"))).toBe("not-startable");
    expect(store.getRun(run.id)!.round).toBe(1);

    await eng.processNext();
    const step = store.createStep({ runId: run.id, role: "verify", state: STEP_STATE.asked });
    store.addQuestion({ runId: run.id, stepId: step.id, question: "Which one?" });
    expect(code(() => eng.startRound(run.id, "verify"))).toBe("not-startable");
    store.updateStep(step.id, { state: STEP_STATE.done });
    store.answerQuestion(store.openQuestions(run.id)[0]!.id, "that one");
    store.updateRun(run.id, { state: RUN_STATE.blocked });
    expect(code(() => eng.startRound(run.id, "verify"))).toBe("not-startable");
    store.updateRun(run.id, { state: RUN_STATE.awaitingHuman });
    store.updateStep(step.id, { state: STEP_STATE.running });
    expect(code(() => eng.startRound(run.id, "verify"))).toBe("not-startable");
    store.updateStep(step.id, { state: STEP_STATE.done });
    await eng.stop();
    expect(code(() => eng.startRound(run.id, "verify"))).toBe("stopping");
    expect(store.getRun(run.id)!.round).toBe(1);
  });
});

describe("fix loop", () => {
  const problemOf = (label: string, over: Record<string, unknown> = {}) => ({
    title: `Finding ${label} blocks the change`,
    severity: "red",
    group: "wrong or missing",
    next: "fix",
    requirements: [],
    expected: "",
    actual: `Defect ${label} in the code.`,
    comments: "",
    proposedFix: `Repair defect ${label}.`,
    ...over,
  });
  /** A review with one red problem addressed to fix. */
  const blocking = (label: string, over: Record<string, unknown> = {}) => ({ review: `## Review\nBlocking finding ${label}.`, problems: [problemOf(label, over)], summary: `Finding ${label} blocks.` });
  /** The ids of the open problems a review prompt lists. */
  const listedIds = (prompt: string): string[] => [...prompt.matchAll(/^- `(s\d+)` \(problem/gm)].map((m) => m[1]!);
  /** A review that finds nothing new and confirms every problem its prompt lists. */
  const clean = (prompt: string) => ({
    review: "## Review\nAll findings addressed.",
    summary: "Nothing blocks merging.",
    threadVerdicts: listedIds(prompt).map((id) => ({ id, status: "confirmed", note: "fixed" })),
  });
  /** A review behavior that returns the given reviews in order, repeating the last one; a function gets the prompt. */
  const reviews = (...values: unknown[]) => {
    let n = 0;
    return (input: SessionRunInput) => {
      const value = values[Math.min(n, values.length - 1)];
      return okResult({ sessionId: `sess-review-${n++}`, output: { ok: true, value: typeof value === "function" ? (value as (p: string) => unknown)(input.prompt) : value } });
    };
  };
  const fixSession = (id: string) => () =>
    okResult({
      sessionId: id,
      output: { ok: true, value: { changed: `changed by ${id}`, verified: "reran checks", left: "", evidence: "fix.log: the rerun", verdicts: [] } },
    });
  const implementSession = () => okResult({ sessionId: "sess-implement" });
  const stepsOf = (runId: number, round: number, role: string) => store.listSteps(runId, round).filter((s) => s.role === role);
  const rolesOf = (runId: number, round: number) => store.listSteps(runId, round).map((s) => s.role);
  const evidenceNote = () => backlog.notes.find((n) => n.text.startsWith("Evidence for run"))!.text;
  const roundStarts = (runId: number) =>
    store
      .listEvents({ projectId: project.id })
      .filter((e) => e.kind === "run.roundStarted" && (e.payload as { runId: number }).runId === runId)
      .map((e) => e.payload as { round: number; from: string; fix: { statements?: string[]; comment?: string; text?: string; source: string } })
      .sort((a, b) => a.round - b.round);

  it("runs no fix step after a clean first review", async () => {
    const run = queue("TASK-F1");
    const runner = new FakeRunner(implementSession, undefined, reviews(clean), fixSession("sess-fix-1"));
    const finished = await engine(runner).processNext();

    expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
    expect(runner.fixInputs).toHaveLength(0);
    expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
    expect(roundStarts(run.id)).toEqual([]);
    expect(evidenceNote()).not.toContain("automatic fix round");
    expect(await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8")).toContain("The review found nothing that blocks merging.");
  });

  it("resumes the implement session with the review after a blocking review, then verifies and reviews again as round 2", async () => {
    const run = queue("TASK-F2");
    const { logger, lines } = recordingLogger();
    const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), clean), fixSession("sess-fix-1"));
    const finished = await engine(runner, { models: { implement: "sonnet-x", review: "opus-x" } }, undefined, undefined, { logger }).processNext();

    expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
    expect(rolesOf(run.id, 1)).toEqual(["claim", "worktree", "prepare", "implement", "sync", "verify", "review"]);
    expect(rolesOf(run.id, 2)).toEqual(["fix", "sync", "verify", "review", "evidence"]);
    expect(runner.fixInputs).toHaveLength(1);
    const fix = runner.fixInputs[0]!;
    expect(fix.resumeSessionId).toBe("sess-implement");
    expect(fix.model).toBe("sonnet-x");
    expect(fix.cwd).toBe(runner.inputs[0]!.cwd);
    expect(fix.limits).toMatchObject({ maxTurns: budgetsSchema.parse({}).perStepTurns });
    expect(fix.prompt).toContain("Defect A in the code.");
    expect(fix.prompt).toContain("Address each statement below");
    expect(fix.prompt).not.toContain(INTERRUPTED_NOTE);
    expect(fix.prompt).toContain("Commit");
    expect(fix.prompt).toContain(evidenceOutputDir(home, run.id, 2));
    expect(Object.keys(fix.mcpServers ?? {})).toContain(OPERATOR_QUESTION_SERVER);
    expect(stepsOf(run.id, 2, "fix")[0]).toMatchObject({ state: STEP_STATE.done, model: "sonnet-x", sessionId: "sess-fix-1" });
    // The round's input lists the review's problem by its id, and the prompt gives it in full.
    const problemRef = store.listStatements(run.id).find((s) => s.kind === "problem")!.ref;
    expect(roundStarts(run.id)).toEqual([{ runId: run.id, round: 2, from: "fix", fix: { source: "review", statements: [problemRef] } }]);
    expect(fix.prompt).toContain(`#### \`${problemRef}\` (problem, round 1, red, next: fix) Finding A blocks the change`);
    expect(fix.prompt).toContain("Proposed fix: Repair defect A.");
    expect(lines.filter((l) => l.message === ENGINE_LOG.runState).map((l) => `${l.fields.from}>${l.fields.to}`)).toContain("review>fix");
    expect(lines.some((l) => l.message === ENGINE_LOG.stepStarted && l.fields.step === "fix")).toBe(true);

    // The earlier review's markdown is not pasted into a later review's prompt.
    expect(runner.reviewInputs[0]!.prompt).not.toContain("Previous review");
    expect(runner.reviewInputs[1]!.prompt).not.toContain("Previous review");
    expect(runner.reviewInputs[1]!.prompt).not.toContain("Blocking finding A.");
    // The fix round's notes are on the task, and a clean final review adds a standing line.
    expect(backlog.notes.some((n) => n.text.startsWith("Fix round 2 (review), session sess-fix-1:") && n.text.includes("Changed: changed by sess-fix-1"))).toBe(true);
    expect(evidenceNote()).toContain("The review found nothing that blocks merging after 1 automatic fix round.");
    expect(evidenceNote()).not.toContain("Final review:");
  });

  it("keeps every round's evidence, shows the final round in the bundle and links the earlier rounds", async () => {
    const run = queue("TASK-F3");
    const verify = async (input: SessionRunInput) => {
      const step = store.getStep(input.stepId)!;
      const dir = evidenceOutputDir(home, step.runId, step.round);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "check.log"), `round ${step.round}\n`);
      return okResult({
        sessionId: "sess-verify",
        output: {
          ok: true,
          value: {
            writeUp: `write-up round ${step.round}`,
            driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [],
            criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "", artifacts: ["check.log"], note: `round ${step.round}` }],
            checks: [],
            testRun: undefined,
          },
        },
      });
    };
    const runner = new FakeRunner(implementSession, verify, reviews(blocking("A"), blocking("B"), clean), fixSession("sess-fix"));
    await engine(runner).processNext();

    const root = evidenceOutputDir(home, run.id);
    expect(store.getRun(run.id)!.round).toBe(3);
    expect(await readFile(join(root, "check.log"), "utf8")).toBe("round 1\n");
    expect(await readFile(join(root, "round-2", "check.log"), "utf8")).toBe("round 2\n");
    expect(await readFile(join(root, "round-3", "check.log"), "utf8")).toBe("round 3\n");
    const bundle = await readFile(join(root, "evidence.md"), "utf8");
    expect(bundle).toContain("write-up round 3");
    expect(bundle).not.toContain("write-up round 2");
    expect(bundle).toContain("[round-3/check.log](round-3/check.log)");
    expect(bundle).toContain("(round-2/)");
    expect(bundle).toContain("Round 1's files are in this evidence folder");
    expect(judgedOf(run.id, 3).find((r) => r.kind === "ac")!.artifacts).toEqual(["check.log"]);
    // Round 3's reviewer gets no earlier review markdown.
    expect(runner.reviewInputs[2]!.prompt).not.toContain("Previous review");
    expect(runner.reviewInputs[2]!.prompt).not.toContain("Blocking finding B.");
    expect(runner.reviewInputs[2]!.prompt).not.toContain("Blocking finding A.");
  });

  it("stops after review.maxFixRounds, goes on to evidence and says the review still blocks, with the final review", async () => {
    const run = queue("TASK-F4");
    const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), blocking("B"), blocking("C")), fixSession("sess-fix"));
    const finished = await engine(runner, { review: { maxFixRounds: 2 } }).processNext();

    expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 3 });
    expect(runner.fixInputs).toHaveLength(2);
    expect(runner.fixInputs[0]!.resumeSessionId).toBe("sess-implement");
    expect(runner.fixInputs[1]!.resumeSessionId).toBe("sess-fix");
    expect(runner.fixInputs[1]!.prompt).toContain("Defect B in the code.");
    expect(rolesOf(run.id, 3)).toEqual(["fix", "sync", "verify", "review", "evidence"]);
    expect(roundStarts(run.id).map((r) => r.round)).toEqual([2, 3]);
    expect(backlog.statuses.at(-1)).toMatchObject({ status: TEST_STATUSES.review });
    const note = evidenceNote();
    expect(note).toContain("The review still blocks merging after 2 automatic fix rounds.");
    expect(note).toContain("Blocking finding C.");
    expect(note).not.toContain("Blocking finding A.");
    const bundle = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
    expect(bundle).toContain("The review still blocks merging after 2 automatic fix rounds.");
    expect(bundle).toContain("Blocking finding C.");
  });

  it("starts no fix step when review.maxFixRounds is 0 and says so", async () => {
    const run = queue("TASK-F5");
    const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A")), fixSession("sess-fix"));
    const finished = await engine(runner, { review: { maxFixRounds: 0 } }).processNext();

    expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
    expect(runner.fixInputs).toHaveLength(0);
    expect(evidenceNote()).toContain("automatic fix rounds are turned off");
    expect(evidenceNote()).toContain("Blocking finding A.");
    expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
  });

  it("does not count a human-sourced round against the automatic rounds", async () => {
    const run = queue("TASK-F6");
    const runner = new FakeRunner(implementSession, undefined, reviews(clean, blocking("A"), clean), fixSession("sess-fix"));
    const eng = engine(runner, { review: { maxFixRounds: 1 } });
    await eng.processNext();
    expect(runner.fixInputs).toHaveLength(0);

    expect(eng.startRound(run.id, "fix", { comment: "Please rename the helper.", source: "human" })).toBe(2);
    expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.fix });
    await eng.processNext();
    // Round 2 (human) ended with a blocking review: the one automatic round is still available.
    expect(runner.fixInputs).toHaveLength(2);
    expect(runner.fixInputs[0]!.prompt).toContain("Please rename the helper.");
    expect(runner.fixInputs[0]!.prompt).toContain("Comment from the human reviewer");
    expect(runner.fixInputs[1]!.prompt).toContain("Defect A in the code.");
    expect(roundStarts(run.id).map((r) => r.fix.source)).toEqual(["human", "review"]);
    expect(store.getRun(run.id)).toMatchObject({ round: 3, state: RUN_STATE.awaitingHuman });
  });

  it("refuses a fix round with no text to act on", async () => {
    const run = queue("TASK-F7");
    const eng = engine(new FakeRunner());
    await eng.processNext();
    for (const fix of [undefined, { comment: "  ", source: "human" as const }, { statementIds: [], source: "review" as const }]) {
      try {
        eng.startRound(run.id, "fix", fix);
        throw new Error("no error");
      } catch (err) {
        expect(err).toBeInstanceOf(RoundError);
        expect((err as RoundError).code).toBe("missing-fix-input");
      }
    }
    expect(store.getRun(run.id)!.round).toBe(1);
  });

  it("blocks the run when the budget is spent before the fix", async () => {
    const run = queue("TASK-F8");
    const spend = (usd: number, inner: () => SessionResult) => (input: SessionRunInput) => {
      store.updateStep(input.stepId, { costUsd: usd });
      return inner();
    };
    const runner = new FakeRunner(spend(0.6, implementSession), spend(0.5, emptyVerifyResult), spend(0.5, () => okResult({ output: { ok: true, value: blocking("A") } })));
    const finished = await engine(runner, { budgets: { perRunUsd: 1.5 } }, undefined, undefined, {
      budgets: budgetsSchema.parse({ perRunUsd: 1.5 }),
    }).processNext();

    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toBe("run budget of $1.5 is spent");
    expect(runner.fixInputs).toHaveLength(0);
    expect(backlog.comments.at(-1)!.text).toContain("blocked: fix");
    expect(store.getRun(run.id)!.round).toBe(2);
    expect(stepsOf(run.id, 2, "fix")).toHaveLength(0);
  });

  it("counts a fix step's cost and limits like any step", async () => {
    const run = queue("TASK-F9");
    const runner = new FakeRunner(
      implementSession,
      undefined,
      reviews(blocking("A"), clean),
      (input) => {
        store.updateStep(input.stepId, { costUsd: 0.7 });
        return fixSession("sess-fix")();
      },
    );
    await engine(runner).processNext();
    expect(store.getRunCostUsd(run.id)).toBeCloseTo(0.7);
    const remaining = runner.fixInputs[0]!.limits!.maxBudgetUsd!;
    expect(remaining).toBeLessThanOrEqual(budgetsSchema.parse({}).perRunUsd);
    expect(runner.fixInputs[0]!.limits!.wallClockMs).toBeGreaterThan(0);
  });

  describe("a failing verify test rerun", () => {
    /** The verify.tests config of the test in progress: verifyExits sets it up with a command that exits as listed. */
    let TESTS: { verify: { tests: string } } = { verify: { tests: "" } };
    const failure = { failures: ["suite > adds", "suite > removes"], excerpt: "FAIL suite > adds\nexpected 1 to be 2" };
    /**
     * A verify session that reports what the agent adds to factory's test run (`extra`), and sets TESTS to a
     * fixture command whose Nth invocation (0-based) exits as `exits` says and prints `log`.
     */
    const verifyExits = (exits: number[], extra: Record<string, unknown> = failure, log = "FAIL suite > adds\nFAIL suite > removes\nfull failing output\n") => {
      const dir = join(home, "tests-fixture", "default");
      mkdirSync(dir, { recursive: true });
      const script = join(dir, "run-tests.cjs");
      writeFileSync(script, FIXTURE_SCRIPT);
      writeFileSync(join(dir, "output.txt"), log);
      TESTS = { verify: { tests: `${JSON.stringify(process.execPath)} ${JSON.stringify(script)} ${JSON.stringify(join(dir, "counter.txt"))} ${exits.join(",")} ${JSON.stringify(join(dir, "output.txt"))}` } };
      return async (input: SessionRunInput) => {
        const step = store.getStep(input.stepId)!;
        const evidence = evidenceOutputDir(home, step.runId, step.round);
        await mkdir(evidence, { recursive: true });
        await writeFile(join(evidence, "check.log"), "checked\n");
        return okResult({
          sessionId: "sess-verify",
          output: {
            ok: true,
            value: {
              writeUp: "verified",
              driveGuidance: { found: true, source: "CLAUDE.md" },
              walkthrough: [],
              decisions: [],
              criteria: [],
              checks: [],
              testRun: extra,
            },
          },
        });
      };
    };

    it("starts a fix round with source verify, then runs sync, verify, review and evidence", async () => {
      const run = queue("TASK-VF1");
      const runner = new FakeRunner(implementSession, verifyExits([1, 0]), reviews(clean), fixSession("sess-fix"));
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 1 } }).processNext();

      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(rolesOf(run.id, 1)).toEqual(["claim", "worktree", "prepare", "implement", "sync", "verify", "test-run", "base-tests"]);
      expect(stepsOf(run.id, 1, "verify")[0]!.state).toBe(STEP_STATE.done);
      expect(rolesOf(run.id, 2)).toEqual(["fix", "sync", "verify", "test-run", "review", "evidence"]);
      expect(roundStarts(run.id)).toHaveLength(1);
      expect(roundStarts(run.id)[0]).toMatchObject({ round: 2, from: "fix", fix: { source: "verify" } });
      expect(runner.reviewInputs).toHaveLength(1);
    });

    it("gives the fix step the command, exit code, failing test names, excerpt and the full log path", async () => {
      const run = queue("TASK-VF2");
      const runner = new FakeRunner(implementSession, verifyExits([2, 0]), reviews(clean), fixSession("sess-fix"));
      await engine(runner, { ...TESTS, review: { maxFixRounds: 1 } }).processNext();

      const prompt = runner.fixInputs[0]!.prompt;
      expect(prompt).toContain("Failing test rerun to fix");
      expect(prompt).toContain(`Test command: ${TESTS.verify.tests}`);
      expect(prompt).toContain("Exit code: 2");
      expect(prompt).toContain("- suite > adds");
      expect(prompt).toContain("- suite > removes");
      expect(prompt).toContain("expected 1 to be 2");
      expect(prompt).toContain(join(evidenceOutputDir(home, run.id), "test-run.log"));
      expect(runner.fixInputs[0]!.resumeSessionId).toBe("sess-implement");
    });

    it("falls back to the end of the saved log when the report has no excerpt", async () => {
      queue("TASK-VF3");
      const log = `${"noise\n".repeat(2000)}FAIL suite > adds\nFAIL suite > removes\nthe last lines of output\n`;
      const runner = new FakeRunner(implementSession, verifyExits([1, 0], { failures: failure.failures }, log), reviews(clean), fixSession("sess-fix"));
      await engine(runner, { ...TESTS, review: { maxFixRounds: 1 } }).processNext();

      const prompt = runner.fixInputs[0]!.prompt;
      expect(prompt).toContain("the last lines of output");
      expect(prompt).toContain("- suite > adds");
      expect(prompt.length).toBeLessThan(log.length);
    });

    it("starts no round when every failing test also fails on the base commit", async () => {
      const run = queue("TASK-VF3B");
      const runner = new FakeRunner(implementSession, verifyExits([1]), reviews(clean), fixSession("sess-fix"));
      runner.baseBehavior = () =>
        okResult({ output: { ok: true, value: { results: failure.failures.map((test) => ({ test, failsOnBase: true, note: "ran it" })), summary: "ran on base" } } });
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
      expect(runner.fixInputs).toHaveLength(0);
      expect(roundStarts(run.id)).toEqual([]);
    });

    it("lists only the failures that are not already failing on base in the fix text", async () => {
      queue("TASK-VF3C");
      const runner = new FakeRunner(implementSession, verifyExits([1, 0]), reviews(clean), fixSession("sess-fix"));
      runner.baseBehavior = () =>
        okResult({ output: { ok: true, value: { results: [{ test: "suite > adds", failsOnBase: true, note: "ran it" }, { test: "suite > removes", failsOnBase: false, note: "ran it" }], summary: "s" } } });
      await engine(runner, { ...TESTS, review: { maxFixRounds: 1 } }).processNext();
      const prompt = runner.fixInputs[0]!.prompt;
      expect(prompt).toContain("- suite > removes");
      expect(prompt).not.toContain("- suite > adds");
    });

    it("puts a line in the task notes headed as a failed verify round", async () => {
      queue("TASK-VF4");
      const runner = new FakeRunner(implementSession, verifyExits([1, 1, 0]), reviews(clean), fixSession("sess-fix"));
      await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();
      expect(backlog.notes.some((n) => n.text.includes("Fix round 2 (failed verify), session sess-fix"))).toBe(true);
      expect(backlog.notes.some((n) => n.text.includes("Fix round 3 (failed verify), session sess-fix"))).toBe(true);
    });

    it("blocks the run when the tests still fail after review.maxFixRounds rounds, and runs no review or evidence in that round", async () => {
      const run = queue("TASK-VF5");
      const runner = new FakeRunner(implementSession, verifyExits([1]), reviews(clean), fixSession("sess-fix"));
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();

      expect(finished).toMatchObject({ state: RUN_STATE.blocked, round: 3 });
      expect(finished!.outcome).toContain("the tests still fail after 2 fix rounds");
      expect(finished!.outcome).toContain("exited with code 1");
      expect(runner.fixInputs).toHaveLength(2);
      expect(rolesOf(run.id, 3)).toEqual(["fix", "sync", "verify", "test-run", "base-tests"]);
      expect(runner.reviewInputs).toHaveLength(0);
      expect(stepsOf(run.id, 3, "evidence")).toHaveLength(0);
    });

    it("blocks without a round and says the rounds are off when review.maxFixRounds is 0", async () => {
      const run = queue("TASK-VF6");
      const runner = new FakeRunner(implementSession, verifyExits([1]), reviews(clean), fixSession("sess-fix"));
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 0 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.blocked, round: 1 });
      expect(finished!.outcome).toContain("automatic fix rounds are turned off");
      expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
    });

    it("reruns verify and the tests when a run blocked by the cap is resumed with a changed test command, and goes on to review and evidence when they pass", async () => {
      const run = queue("TASK-VF6B");
      const runner = new FakeRunner(implementSession, verifyExits([1]), reviews(clean), fixSession("sess-fix"));
      expect((await engine(runner, { ...TESTS, review: { maxFixRounds: 0 } }).processNext())!.state).toBe(RUN_STATE.blocked);
      expect(stepsOf(run.id, 1, "verify").map((s) => s.state)).toEqual([STEP_STATE.failed]);

      const passing = await fixtureTests({ name: "passing" });
      const eng = engine(runner, { verify: passing.config, review: { maxFixRounds: 0 } });
      await eng.resumeRun(run.id, "web");
      const finished = await eng.processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
      expect(runner.verifyInputs).toHaveLength(2);
      expect(stepsOf(run.id, 1, "verify").map((s) => s.state)).toEqual([STEP_STATE.failed, STEP_STATE.done]);
      expect(stepsOf(run.id, 1, "test-run").map((s) => s.state)).toEqual([STEP_STATE.done, STEP_STATE.done]);
      expect(stepsOf(run.id, 1, "evidence")).toHaveLength(1);
    });

    it("blocks again on a resume when the tests still fail and no round is left", async () => {
      const run = queue("TASK-VF6C");
      const runner = new FakeRunner(implementSession, verifyExits([1]), reviews(clean), fixSession("sess-fix"));
      const eng = engine(runner, { ...TESTS, review: { maxFixRounds: 0 } });
      await eng.processNext();
      await eng.resumeRun(run.id, "web");
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("automatic fix rounds are turned off");
      expect(runner.verifyInputs).toHaveLength(2);
    });

    it("stores the failing rerun as a factory note addressed to fix, lists it in the round input and gives it in full", async () => {
      const run = queue("TASK-VF-N");
      const runner = new FakeRunner(implementSession, verifyExits([1, 0]), reviews(clean), fixSession("sess-fix"));
      await engine(runner, TESTS).processNext();
      const [start] = roundStarts(run.id);
      const note = store.listStatements(run.id).find((r) => r.kind === "note" && r.author === "factory")!;
      expect(start!.fix).toEqual({ source: "verify", statements: [note.ref] });
      expect(note).toMatchObject({ next: "fix", round: 2, stepId: null, data: { source: "verify" } });
      expect(note.body).toContain(`Test command: ${TESTS.verify.tests}`);
      expect(note.body).toContain("suite > adds");
      const prompt = runner.fixInputs[0]!.prompt;
      expect(prompt).toContain("## Failing test rerun to fix\n### Statements to address");
      expect(prompt).toContain(`#### \`${note.ref}\` (note, round 2, next: fix)`);
      expect(prompt).toContain(`Test command: ${TESTS.verify.tests}`);
      // A note is not an open problem, so it is not carried into later rounds.
      expect(openThreads(store.listStatements(run.id)).filter((t) => t.kind === "note")).toEqual([]);
    });

    it("counts review and verify rounds together against the cap", async () => {
      const run = queue("TASK-VF7");
      // Round 1: verify passes, review blocks (round 2). Round 2: verify fails, no round left.
      const runner = new FakeRunner(implementSession, verifyExits([0, 1]), reviews(blocking("A")), fixSession("sess-fix"));
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 1 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.blocked, round: 2 });
      expect(finished!.outcome).toContain("the tests still fail after 1 fix round");
      expect(roundStarts(run.id).map((r) => r.fix.source)).toEqual(["review"]);
    });

    it("starts a verify round after a review round when the cap leaves one", async () => {
      const run = queue("TASK-VF8");
      const runner = new FakeRunner(implementSession, verifyExits([0, 1, 0]), reviews(blocking("A"), clean), fixSession("sess-fix"));
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 3 });
      expect(roundStarts(run.id).map((r) => r.fix.source)).toEqual(["review", "verify"]);
    });

    it("does not count a conflict round against the cap", async () => {
      const run = queue("TASK-VF9");
      const eng = engine(new FakeRunner(implementSession, verifyExits([1, 0]), reviews(clean), fixSession("sess-fix")), { ...TESTS, review: { maxFixRounds: 1 } });
      await eng.processNext();
      expect(roundStarts(run.id).map((r) => r.fix.source)).toEqual(["verify"]);
      // A conflict-sourced start event on the same run does not use up the cap.
      store.appendEvent({
        projectId: project.id,
        taskId: store.getRun(run.id)!.taskId,
        kind: "run.roundStarted",
        payload: { runId: run.id, round: 9, from: "fix", fix: { text: "x", source: "conflict" } },
      });
      expect((eng as unknown as { automaticFixRounds(r: unknown): number }).automaticFixRounds(store.getRun(run.id)!)).toBe(1);
    });

    it.each([
      ["a changed worktree", { act: (input: SessionRunInput) => writeFile(join(input.cwd, "stray.txt"), "x\n") }, "verify changed the worktree"],
    ])("still blocks and starts no round for %s together with a failing rerun", async (_label, { act }, reason) => {
      const run = queue("TASK-VF10");
      const exits = verifyExits([1]);
      const runner = new FakeRunner(implementSession, async (input) => {
        await act(input);
        return exits(input);
      });
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain(reason);
      expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
      expect(roundStarts(run.id)).toEqual([]);
    });

    it("blocks and starts no round when the repo has no documented way to drive the app", async () => {
      const run = queue("TASK-VF10B");
      const exits = verifyExits([1]);
      const runner = new FakeRunner(implementSession, async (input) => {
        const result = await exits(input);
        (result.output as { value: { driveGuidance: unknown } }).value.driveGuidance = { found: false, source: "CLAUDE.md only covers unit tests" };
        return result;
      });
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("no documented way to drive the real app");
      expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
      expect(roundStarts(run.id)).toEqual([]);
    });

    it("blocks and starts no round when the dev server does not start", async () => {
      const run = queue("TASK-VF11");
      const runner = new FakeRunner(implementSession, verifyExits([1]));
      const config = { verify: { tests: TESTS.verify.tests, app: { start: `${JSON.stringify(process.execPath)} -e "process.exit(3)"`, url: "http://127.0.0.1:{port}/" } }, review: { maxFixRounds: 2 } };
      const finished = await engine(runner, config, undefined, undefined, {}).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("the dev server did not start");
      expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
    });

    it("blocks and starts no round when Verify changed factory's log of a failing run", async () => {
      const run = queue("TASK-VF12");
      const session = verifyExits([1]);
      const runner = new FakeRunner(implementSession, async (input) => {
        const result = await session(input);
        await writeFile(join(evidenceOutputDir(home, run.id), "test-run.log"), "FAIL suite > adds\nrewritten\n");
        return result;
      });
      const finished = await engine(runner, { ...TESTS, review: { maxFixRounds: 2 } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("the factory test log test-run.log changed during the verify step");
      expect(store.listSteps(run.id).some((s) => s.role === "fix")).toBe(false);
    });

    it("starts the round once after a restart between the finished verify and the round start", async () => {
      const run = queue("TASK-VF13");
      let first: RunEngine | undefined;
      let calls = 0;
      const exits = verifyExits([1, 0]);
      // The engine stops just as the failing verify returns, so the round is never started.
      const stoppingVerify = async (input: SessionRunInput) => {
        const result = await exits(input);
        if (calls++ === 0) await first!.stop();
        return result;
      };
      const config = { ...TESTS, review: { maxFixRounds: 1 } };
      first = engine(new FakeRunner(implementSession, stoppingVerify, reviews(clean), fixSession("sess-fix")), config);
      await first.processNext();
      expect(store.getRun(run.id)).toMatchObject({ round: 1 });
      expect(roundStarts(run.id)).toEqual([]);

      const after = new FakeRunner(implementSession, exits, reviews(clean), fixSession("sess-fix"));
      const finished = await engine(after, config).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(after.fixInputs).toHaveLength(1);
      expect(roundStarts(run.id)).toHaveLength(1);
    });

    it("reads a stored report whose testRun has no excerpt", () => {
      const parsed = storedVerifyReportSchema.parse({
        writeUp: "w",
        driveGuidance: { found: true, source: "CLAUDE.md" },
        walkthrough: [],
        decisions: [],
        criteria: [],
        checks: [],
        testRun: { command: "pnpm -r test", exitCode: 1, transcript: "tests.log" },
      });
      expect(parsed.testRun).toEqual({ command: "pnpm -r test", exitCode: 1, transcript: "tests.log" });
    });
  });

  describe("interruptions", () => {
    /** A fix session during which the engine stops, as a factoryd shutdown does. */
    const stoppingFix = (getEngine: () => RunEngine, id: string) => async () => {
      await getEngine().stop();
      return okResult({ sessionId: id, exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
    };

    it("writes no status for an automatic review fix round because the task is still active", async () => {
      queue("TASK-F9a");
      backlog.taskStatus = TEST_STATUSES.active;
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), clean), fixSession("sess-fix-1"));
      const finished = await engine(runner).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(runner.fixInputs).toHaveLength(1);
      expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.review]);
    });

    it("writes the active status once for a send-back fix round resumed after a restart", async () => {
      const run = queue("TASK-F9b");
      const first0 = new FakeRunner(implementSession, undefined, reviews(clean));
      await engine(first0, { review: { maxFixRounds: 0 } }).processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);

      backlog.taskStatus = TEST_STATUSES.review;
      backlog.statuses.length = 0;
      let first: RunEngine | undefined;
      const interrupted = new FakeRunner(implementSession, undefined, reviews(clean), stoppingFix(() => first!, "sess-fix-a"));
      first = engine(interrupted, { review: { maxFixRounds: 0 } });
      await first.sendBack(run.id, "Rename the helper.", "web");
      await first.processNext();
      expect(stepsOf(run.id, 2, "fix").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
      expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);

      // The real backlog now reports the status the first engine wrote.
      backlog.taskStatus = TEST_STATUSES.active;
      const after = new FakeRunner(implementSession, undefined, reviews(clean), fixSession("sess-fix-b"));
      const finished = await engine(after, { review: { maxFixRounds: 0 } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(after.fixInputs).toHaveLength(1);
      expect(backlog.statuses.filter((s) => s.status === TEST_STATUSES.active)).toHaveLength(1);
      expect(backlog.statuses.at(-1)!.status).toBe(TEST_STATUSES.review);
    });

    it("resumes an interrupted fix with its own session and the interrupted note, without a second round", async () => {
      const run = queue("TASK-F10");
      let first: RunEngine | undefined;
      const interrupted = new FakeRunner(implementSession, undefined, reviews(blocking("A")), stoppingFix(() => first!, "sess-fix-a"));
      first = engine(interrupted, { review: { maxFixRounds: 1 } });
      await first.processNext();
      expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.fix });
      expect(stepsOf(run.id, 2, "fix").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);

      const after = new FakeRunner(implementSession, undefined, reviews(blocking("B")), fixSession("sess-fix-b"));
      const finished = await engine(after, { review: { maxFixRounds: 1 } }).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(after.fixInputs).toHaveLength(1);
      expect(after.fixInputs[0]!.resumeSessionId).toBe("sess-fix-a");
      expect(after.fixInputs[0]!.prompt).toBe(INTERRUPTED_NOTE);
      expect(after.fixInputs[0]!.prompt).not.toContain("Defect A in the code.");
      expect(stepsOf(run.id, 2, "fix").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
      // The count came from the stored round start: the blocking review of round 2 starts no third round.
      expect(roundStarts(run.id)).toHaveLength(1);
      expect(store.getRun(run.id)!.round).toBe(2);
      expect(evidenceNote()).toContain("The review still blocks merging after 1 automatic fix round.");
    });

    it("resumes in round 2's verify after a restart without starting another fix", async () => {
      const run = queue("TASK-F11");
      let first: RunEngine | undefined;
      let verifyCalls = 0;
      const stoppingVerify = async () => {
        if (verifyCalls++ === 0) return emptyVerifyResult();
        await first!.stop();
        return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
      };
      const interrupted = new FakeRunner(implementSession, stoppingVerify, reviews(blocking("A")), fixSession("sess-fix"));
      first = engine(interrupted, { review: { maxFixRounds: 1 } });
      await first.processNext();
      expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.verify });
      expect(stepsOf(run.id, 2, "fix").map((s) => s.state)).toEqual([STEP_STATE.done]);
      expect(stepsOf(run.id, 2, "verify").map((s) => s.state)).toEqual([STEP_STATE.interrupted]);

      const after = new FakeRunner(implementSession, undefined, reviews(blocking("B")), fixSession("sess-fix-2"));
      const finished = await engine(after, { review: { maxFixRounds: 1 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(after.fixInputs).toHaveLength(0);
      expect(after.inputs).toHaveLength(0);
      expect(after.verifyInputs).toHaveLength(1);
      expect(after.verifyInputs[0]!.prompt).toContain(INTERRUPTED_NOTE);
      expect(after.reviewInputs[0]!.prompt).not.toContain("Previous review");
      expect(roundStarts(run.id)).toHaveLength(1);
      expect(evidenceNote()).toContain("still blocks merging after 1 automatic fix round.");
    });

    it("repeats the fix decision after a restart between the review and the new round, without repeating a round", async () => {
      const run = queue("TASK-F12");
      let first: RunEngine | undefined;
      let calls = 0;
      // The engine stops just as the blocking review comes back, so the round is never started.
      const stoppingReview = async () => {
        calls++;
        if (calls === 1) await first!.stop();
        return okResult({ sessionId: "sess-review", output: { ok: true, value: blocking("A") } });
      };
      first = engine(new FakeRunner(implementSession, undefined, stoppingReview, fixSession("sess-fix")), { review: { maxFixRounds: 1 } });
      await first.processNext();
      expect(store.getRun(run.id)).toMatchObject({ round: 1, state: RUN_STATE.review });
      expect(stepsOf(run.id, 1, "review").map((s) => s.state)).toEqual([STEP_STATE.done]);
      expect(roundStarts(run.id)).toEqual([]);

      const after = new FakeRunner(implementSession, undefined, stoppingReview, fixSession("sess-fix"));
      const finished = await engine(after, { review: { maxFixRounds: 1 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(after.reviewInputs).toHaveLength(1);
      expect(after.fixInputs).toHaveLength(1);
      expect(roundStarts(run.id)).toHaveLength(1);
    });

    it("blocks a fix that was interrupted too many times", async () => {
      const run = queue("TASK-F13");
      const eng = engine(new FakeRunner(implementSession, undefined, reviews(clean)));
      await eng.processNext();
      eng.startRound(run.id, "fix", { comment: "Rename it.", source: "human" });
      for (let i = 0; i < MAX_STEP_ATTEMPTS; i++) store.createStep({ runId: run.id, role: "fix", state: STEP_STATE.interrupted });
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toBe(`fix was interrupted ${MAX_STEP_ATTEMPTS} times; not rerunning`);
    });
  });

  describe("operator questions in a fix", () => {
    it("asks, waits and resumes the fix session with the reply", async () => {
      const run = queue("TASK-F14");
      let asked = false;
      const asking = async (input: SessionRunInput) => {
        if (!asked) {
          asked = true;
          await askOperator(input, "Rename or delete?");
          return okResult({ sessionId: "sess-fix-ask", resultText: "waiting" });
        }
        return fixSession("sess-fix-ask")();
      };
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), clean), asking);
      const eng = engine(runner);
      const waiting = await eng.processNext();

      expect(waiting).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      const fixStep = stepsOf(run.id, 2, "fix")[0]!;
      expect(fixStep.state).toBe(STEP_STATE.asked);
      expect(replyableQuestions(store, store.getRun(run.id)!).map((q) => q.question)).toEqual(["Rename or delete?"]);
      expect(runner.verifyInputs).toHaveLength(1);

      await eng.reply(run.id, "Rename it.");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.fix);
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(runner.fixInputs).toHaveLength(2);
      expect(runner.fixInputs[1]!.resumeSessionId).toBe("sess-fix-ask");
      expect(runner.fixInputs[1]!.prompt).toContain("Rename it.");
      expect(stepsOf(run.id, 2, "fix").map((s) => s.state)).toEqual([STEP_STATE.asked, STEP_STATE.done]);
      expect(rolesOf(run.id, 2)).toEqual(["fix", "fix", "sync", "verify", "review", "evidence"]);
    });
  });

  describe("rounds from statements", () => {
    const withOperator = { next: "operator", title: "The operator must confirm the wording in the task" };
    const reviewOf = (...problems: Record<string, unknown>[]) => ({ review: "## Review\nProblems found.", problems, summary: "Problems found." });
    const listedInPrompt = (prompt: string): string[] => [...prompt.matchAll(/^#### `(s\d+)`/gm)].map((m) => m[1]!);
    /** The open problems and choices the review wrote, through the given round. */
    const openReviewThreads = (runId: number, round: number) => openThreads(store.listStatements(runId), { throughRound: round }).filter((t) => t.author.startsWith("review:"));
    const refOf = (runId: number, title: string): string => store.listStatements(runId).find((r) => r.title === title)!.ref;
    /** A fix session that answers each statement it was given with the given verdict builder, plus extra verdicts. */
    const verdictFix = (answer: (ids: string[]) => unknown[]) => (input: SessionRunInput) =>
      okResult({ sessionId: "sess-fix", output: { ok: true, value: { changed: "c", verified: "v", left: "", evidence: "", verdicts: answer(listedInPrompt(input.prompt)) } } });
    const fixVerdictRows = (runId: number) => store.listStatements(runId).filter((r) => r.kind === "verdict" && r.author.startsWith("fix:"));

    it("starts a round for a red problem addressed to fix and stores the fix agent's verdict without closing the problem", async () => {
      const run = queue("TASK-R1");
      const nothingNew = { review: "## Review\nStill open.", summary: "Still open." };
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), nothingNew), verdictFix((ids) => [{ id: ids[0], status: "addressed", note: "Repaired it." }]));
      const finished = await engine(runner, { review: { maxFixRounds: 1 } }).processNext();

      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      const ref = refOf(run.id, "Finding A blocks the change");
      expect(roundStarts(run.id).map((r) => r.fix)).toEqual([{ source: "review", statements: [ref] }]);
      const [verdict] = fixVerdictRows(run.id);
      expect(verdict).toMatchObject({ replyTo: [ref], status: "addressed", body: "Repaired it.", round: 2 });
      expect(verdict!.author).toMatch(/^fix:/);
      // The verdict is a claim: the problem is still open, and the next review sees the claim.
      expect(openReviewThreads(run.id, 2).map((s) => s.ref)).toEqual([ref]);
      expect(runner.reviewInputs[1]!.prompt).toContain("fix agent: addressed, Repaired it.");
      // The fix notes list the verdict.
      expect(backlog.notes.some((n) => n.text.startsWith("Fix round 2") && n.text.includes(`- ${ref}: addressed, Repaired it.`))).toBe(true);
    });

    it("closes the problem when the next review confirms it, and starts no further round", async () => {
      const run = queue("TASK-R1b");
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), clean), verdictFix((ids) => [{ id: ids[0], status: "addressed", note: "ok" }]));
      const finished = await engine(runner).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(roundStarts(run.id)).toHaveLength(1);
      expect(openReviewThreads(run.id, 2)).toEqual([]);
    });

    it("keeps a decline with its reason in front of the next review, drops answers about unlisted ids and declines with no reason, and logs them", async () => {
      const run = queue("TASK-R2");
      const logged: string[] = [];
      const two = { review: "## Review\nTwo.", problems: [problemOf("A"), problemOf("B")], summary: "Two." };
      const nothingNew = { review: "## Review\nStill open.", summary: "Still open." };
      const runner = new FakeRunner(
        implementSession,
        undefined,
        reviews(two, nothingNew),
        verdictFix((ids) => [
          { id: ids[0], status: "declined", note: "It is intended." },
          { id: ids[1], status: "declined", note: "  " },
          { id: "s9999", status: "addressed", note: "not listed" },
        ]),
      );
      await engine(runner, { review: { maxFixRounds: 1 } }, undefined, (m) => logged.push(m)).processNext();

      const rows = fixVerdictRows(run.id);
      expect(rows.map((r) => [r.replyTo[0], r.status])).toEqual([[refOf(run.id, "Finding A blocks the change"), "declined"]]);
      expect(runner.reviewInputs[1]!.prompt).toContain("fix agent: declined, It is intended.");
      expect(logged.some((m) => m.includes("s9999") && m.includes("did not list"))).toBe(true);
      expect(logged.some((m) => m.includes(refOf(run.id, "Finding B blocks the change")) && m.includes("without a reason"))).toBe(true);
    });

    it("logs a statement the fix agent gave no verdict for, and leaves it open", async () => {
      const run = queue("TASK-R2b");
      const logged: string[] = [];
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), { review: "## Review\nOpen.", summary: "Open." }), verdictFix(() => []));
      await engine(runner, { review: { maxFixRounds: 1 } }, undefined, (m) => logged.push(m)).processNext();
      const ref = refOf(run.id, "Finding A blocks the change");
      expect(logged.some((m) => m.includes("gave no verdict") && m.includes(ref))).toBe(true);
      expect(fixVerdictRows(run.id)).toEqual([]);
      expect(openReviewThreads(run.id, 2).map((s) => s.ref)).toEqual([ref]);
    });

    it("starts no round when every open red problem is addressed to the operator, and shows those problems first on the page", async () => {
      const run = queue("TASK-R3");
      const fixable = problemOf("Y", { severity: "yellow" });
      const runner = new FakeRunner(implementSession, undefined, reviews(reviewOf(problemOf("O", withOperator), fixable)), fixSession("sess-fix"));
      const eng = engine(runner);
      const finished = await eng.processNext();

      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
      expect(runner.fixInputs).toHaveLength(0);
      expect(roundStarts(run.id)).toEqual([]);
      expect((eng as unknown as { automaticFixRounds(r: unknown): number }).automaticFixRounds(store.getRun(run.id)!)).toBe(0);
      expect(rolesOf(run.id, 1)).toEqual(["claim", "worktree", "prepare", "implement", "sync", "verify", "review", "evidence"]);
      const page = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
      const problems = page.slice(page.indexOf("## Problems"));
      expect(problems.match(/^### .*$/gm)!.slice(0, 2)).toEqual(["### Waiting for the operator", "### Wrong or missing"]);
      expect(problems).toMatch(/### Waiting for the operator\n\n\S+ \*\*The operator must confirm the wording in the task\*\*/);
      // The review blocked merging, whoever the problem is addressed to.
      expect(backlog.notes.some((n) => n.text.startsWith("Review of run") && n.text.includes("blocks merging") && !n.text.includes("nothing blocks"))).toBe(true);
      expect(evidenceNote()).toContain("The review blocks merging");
      expect((eng as unknown as { finalReview(r: unknown): { blocking: boolean } | undefined }).finalReview(store.getRun(run.id)!)).toMatchObject({ blocking: true });
    });

    it("starts a round for the problems addressed to fix when the review also has a red problem for the operator", async () => {
      const run = queue("TASK-R4");
      const nothingNew = { review: "## Review\nStill open.", summary: "Still open." };
      const runner = new FakeRunner(implementSession, undefined, reviews(reviewOf(problemOf("O", withOperator), problemOf("F")), nothingNew), verdictFix((ids) => ids.map((id) => ({ id, status: "addressed", note: "done" }))));
      const finished = await engine(runner, { review: { maxFixRounds: 1 } }).processNext();

      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      const fixRef = refOf(run.id, "Finding F blocks the change");
      const operatorRef = refOf(run.id, withOperator.title);
      expect(roundStarts(run.id).map((r) => r.fix)).toEqual([{ source: "review", statements: [fixRef] }]);
      const prompt = runner.fixInputs[0]!.prompt;
      expect(listedInPrompt(prompt)).toEqual([fixRef]);
      expect(prompt).toContain("## Also open");
      expect(prompt).toContain(`\`${operatorRef}\``);
      // The operator's problem stays open and is listed first on the final page.
      const page = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
      const problems = page.slice(page.indexOf("## Problems"));
      expect(problems.match(/^### .*$/gm)![0]).toBe("### Waiting for the operator");
      expect(problems).toMatch(/### Waiting for the operator\n\n\S+ \*\*The operator must confirm the wording in the task\*\* `s\d+` \(raised in round 1\)/);
    });

    it("starts no round for a yellow or green problem addressed to fix, or for a red one addressed to verify or for later", async () => {
      const run = queue("TASK-R5");
      const review = reviewOf(
        problemOf("Y", { severity: "yellow" }),
        problemOf("G", { severity: "green" }),
        problemOf("V", { next: "verify" }),
        problemOf("L", { next: "later" }),
        problemOf("N", { next: "nobody" }),
      );
      const runner = new FakeRunner(implementSession, undefined, reviews(review), fixSession("sess-fix"));
      const finished = await engine(runner).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
      expect(runner.fixInputs).toHaveLength(0);
      const stored = store.listStatements(run.id).filter((r) => r.kind === "problem" && r.author.startsWith("review:"));
      expect(stored.map((r) => r.next)).toEqual(["fix", "fix", "verify", "later", null]);
    });

    it("stores a problem for after merge as yellow, so it never counts as an open red problem", async () => {
      const run = queue("TASK-R5b");
      const runner = new FakeRunner(implementSession, undefined, reviews(reviewOf(problemOf("M", { checkAfterMerge: "Check the log after deploy" }))), fixSession("sess-fix"));
      await engine(runner).processNext();
      expect(store.listStatements(run.id).find((r) => r.kind === "problem")).toMatchObject({ next: "later", severity: "yellow" });
      expect(runner.fixInputs).toHaveLength(0);
      expect(backlog.notes.some((n) => n.text.startsWith("Review of run") && n.text.includes("nothing blocks merging"))).toBe(true);
    });

    it("starts no round when no automatic rounds remain, and the run goes to awaiting-human", async () => {
      const run = queue("TASK-R6");
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A")), fixSession("sess-fix"));
      const finished = await engine(runner, { review: { maxFixRounds: 0 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
      expect(roundStarts(run.id)).toEqual([]);
    });

    it("sends a run back with the open problems addressed to fix, listed by id, and the operator's comment", async () => {
      const run = queue("TASK-R7");
      const runner = new FakeRunner(implementSession, undefined, reviews(reviewOf(problemOf("A"), problemOf("O", withOperator))), fixSession("sess-fix"));
      const eng = engine(runner, { review: { maxFixRounds: 0 } });
      await eng.processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
      await eng.sendBack(run.id, "  Rename the helper.  ", "web");

      const fixRef = refOf(run.id, "Finding A blocks the change");
      expect(roundStarts(run.id).map((r) => r.fix)).toEqual([{ source: "human", statements: [fixRef], comment: "Rename the helper." }]);
      // The comment is also stored as the operator's own statement.
      expect(store.listStatements(run.id).find((r) => r.author === "operator")).toMatchObject({ kind: "note", body: "Rename the helper.", round: 2 });
      await eng.processNext();
      const prompt = runner.fixInputs[0]!.prompt;
      expect(prompt).toContain("## Comment from the human reviewer\nRename the helper.");
      expect(prompt).toContain(`#### \`${fixRef}\` (problem, round 1, red, next: fix) Finding A blocks the change`);
      expect(prompt).toContain("Defect A in the code.");
      // The operator's statement of this round is in the comment, not listed a second time.
      expect(prompt.match(/Rename the helper\./g)).toHaveLength(1);
    });

    it("starts no round from a red problem factory derived in an earlier round, and the review notes say nothing blocks", async () => {
      const run = queue("TASK-R10");
      let call = 0;
      const verify = () => {
        call += 1;
        return okResult({
          sessionId: "sess-verify",
          output: { ok: true, value: { writeUp: "v", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], checks: [], criteria: [{ kind: "ac", number: 1, status: call === 1 ? "fail" : "pass", method: "test", proof: "quoted", artifacts: [], note: "n" }] } },
        });
      };
      const runner = new FakeRunner(implementSession, verify, reviews(clean), fixSession("sess-fix"));
      const eng = engine(runner, { review: { maxFixRounds: 2 } });
      await eng.processNext();
      const stale = store.listStatements(run.id).filter((r) => r.kind === "problem" && r.author === "factory" && r.severity === "red" && r.next === "fix");
      expect(stale.length).toBeGreaterThan(0);
      await eng.sendBack(run.id, "again", "web");
      await eng.processNext();

      expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.awaitingHuman });
      expect(roundStarts(run.id).map((r) => r.round)).toEqual([2]);
      const notes = backlog.notes.filter((n) => n.text.startsWith("Review of run"));
      expect(notes.at(-1)!.text).toContain("nothing blocks merging");
    });

    it("still says the review blocked merging after the operator approves a run with an operator-only red problem", async () => {
      const run = queue("TASK-R11");
      const eng = engine(new FakeRunner(implementSession, undefined, reviews(reviewOf(problemOf("O", withOperator))), fixSession("sess-fix")));
      await eng.processNext();
      await eng.approveRun(run.id, "web");
      expect(store.listStatements(run.id).some((r) => r.status === "approved while open")).toBe(true);
      expect((eng as unknown as { finalReview(r: unknown): { blocking: boolean } | undefined }).finalReview(store.getRun(run.id)!)).toMatchObject({ blocking: true });
    });

    it("counts a problem the operator approved while open as closed when the run is sent back after a refused merge", async () => {
      const run = queue("TASK-R12");
      const nothingNew = { review: "## Review\nNothing new.", summary: "Nothing new." };
      const runner = new FakeRunner(implementSession, undefined, reviews(blocking("A"), nothingNew), fixSession("sess-fix"));
      const eng = engine(runner, { review: { maxFixRounds: 0 } });
      await eng.processNext();
      const ref = refOf(run.id, "Finding A blocks the change");
      // What Approve writes on every open thread; the merge then refuses and the run returns to awaiting-human.
      store.addStatements(run.id, null, 1, [{ kind: "verdict", title: "Approved with this still open", body: "", replyTo: [ref], status: "approved while open", author: "operator" }]);
      await eng.sendBack(run.id, "Rename it.", "web");
      expect(roundStarts(run.id).map((r) => r.fix)).toEqual([{ source: "human", statements: [], comment: "Rename it." }]);
      await engine(runner, { review: { maxFixRounds: 2 } }).processNext();

      expect(roundStarts(run.id).map((r) => r.round)).toEqual([2]);
      expect(backlog.notes.filter((n) => n.text.startsWith("Review of run")).at(-1)!.text).toContain("nothing blocks merging");
      // The merge message still says the review blocked, whatever the approval closed.
      expect((eng as unknown as { finalReview(r: unknown): { blocking: boolean } | undefined }).finalReview(store.getRun(run.id)!)).toMatchObject({ blocking: true });
    });

    it("sends a run back with a comment alone when nothing is addressed to fix", async () => {
      const run = queue("TASK-R8");
      const eng = engine(new FakeRunner(implementSession, undefined, reviews(clean)), { review: { maxFixRounds: 0 } });
      await eng.processNext();
      await eng.sendBack(run.id, "Rename the helper.", "web");
      expect(roundStarts(run.id).map((r) => r.fix)).toEqual([{ source: "human", statements: [], comment: "Rename the helper." }]);
    });

    it("still starts a round from a review stored with a blocking flag and no next, using the review text as the comment", async () => {
      const run = queue("TASK-R9");
      const old = { review: "## Review\nOld style finding.", blocking: true, summary: "Blocks." };
      const eng = engine(new FakeRunner(implementSession, undefined, reviews(old, { ...old, blocking: false }), fixSession("sess-fix")));
      const finished = await eng.processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(roundStarts(run.id).map((r) => r.fix)).toEqual([{ source: "review", statements: [], comment: "## Review\nOld style finding." }]);
      expect(backlog.notes.some((n) => n.text.startsWith("Review of run") && n.text.includes("blocks merging") && !n.text.includes("nothing blocks"))).toBe(true);
    });
  });

});

describe("sync step", () => {
  const blocking = (label: string) => ({ review: `## Review\nBlocking finding ${label}.`, blocking: true, summary: `Finding ${label} blocks.` });
  const clean = { review: "## Review\nAll findings addressed.", blocking: false, summary: "Nothing blocks merging." };
  const reviews = (...values: unknown[]) => {
    let n = 0;
    return () => okResult({ sessionId: `sess-review-${n}`, output: { ok: true, value: values[Math.min(n++, values.length - 1)] } });
  };
  const fixResult = () =>
    okResult({ sessionId: "sess-fix", output: { ok: true, value: { changed: "fixed", verified: "reran", left: "", evidence: "", verdicts: [] } } });
  const SETUP = { worktree: { setup: ["echo setup >> setup.log"] } };

  const commit = async (dir: string, file: string, text: string): Promise<void> => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), text);
    await gitIn(dir, "add", file);
    await gitIn(dir, "commit", "-q", "-m", `change ${file}`);
  };
  const rev = async (dir: string, ref: string): Promise<string> => (await gitOut(dir, ["rev-parse", ref])).trim();
  const mergeCount = async (dir: string): Promise<number> => Number((await gitOut(dir, ["rev-list", "--merges", "--count", "HEAD"])).trim());
  const setupRuns = async (dir: string): Promise<number> => (await readFile(join(dir, "setup.log"), "utf8")).split("\n").filter(Boolean).length;
  const rolesOf = (runId: number, round: number) => store.listSteps(runId, round).map((s) => s.role);
  const syncOutput = (runId: number, round: number) => store.latestStepOutput(runId, "sync", STEP_STATE.done, round) as Record<string, unknown>;
  const roundStarts = (runId: number) =>
    store
      .listEvents({ projectId: project.id })
      .filter((e) => e.kind === "run.roundStarted" && (e.payload as { runId: number }).runId === runId)
      .map((e) => e.payload as { round: number; from: string; fix: { text: string; source: string } })
      .sort((a, b) => a.round - b.round);
  /** An implement session that commits its own file and then lets base move. */
  const implementing = (own: [string, string], base: Array<[string, string]> = []) => async (input: SessionRunInput) => {
    await commit(input.cwd!, own[0], own[1]);
    for (const [file, text] of base) await commit(repo, file, text);
    return okResult({ sessionId: "sess-implement" });
  };

  describe("feature branch targets", () => {
    const FEATURE = "feature/TASK-P";
    /** Moves the feature branch forward from the main checkout, then returns to main. */
    const advanceFeature = async (file: string, text: string): Promise<void> => {
      await gitIn(repo, "checkout", "-q", FEATURE);
      await commit(repo, file, text);
      await gitIn(repo, "checkout", "-q", "main");
    };

    it("creates the feature branch from base, stores the target on the run, and syncs, diffs and branches from the feature branch", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      const run = queue("TASK-P.1");
      const mainBefore = await rev(repo, "main");
      const runner = new FakeRunner(async (input) => {
        expect(await rev(repo, FEATURE)).toBe(mainBefore);
        expect(await rev(input.cwd!, "HEAD")).toBe(mainBefore);
        await commit(input.cwd!, "own.txt", "own\n");
        await advanceFeature("sibling.txt", "sibling\n");
        return okResult({ sessionId: "sess-implement" });
      });
      const finished = await engine(runner).processNext();

      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(finished!.targetBranch).toBe(FEATURE);
      const wt = finished!.worktreePath!;
      expect((await gitOut(wt, ["log", "-1", "--format=%s"])).trim()).toBe(`Merge ${FEATURE} into factory/TASK-P.1-r1`);
      expect(await readFile(join(wt, "sibling.txt"), "utf8")).toBe("sibling\n");
      expect(finished!.baseSha).toBe(await rev(repo, FEATURE));
      expect(await rev(repo, "main")).toBe(mainBefore);
      const diff = await diffRun({ mainCheckout: repo, branch: finished!.branch!, targetBranch: FEATURE, baseSha: finished!.baseSha! });
      expect(diff.files.map((f) => f.path)).toEqual(["own.txt"]);
    });

    it("names the feature branch in the conflict fix text", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      queue("TASK-P.1");
      const runner = new FakeRunner(
        async (input) => {
          await commit(input.cwd!, "shared.txt", "mine\n");
          await advanceFeature("shared.txt", "theirs\n");
          return okResult({ sessionId: "sess-implement" });
        },
        undefined,
        undefined,
        async (input) => {
          await writeFile(join(input.cwd!, "shared.txt"), "mine\ntheirs\n");
          await gitIn(input.cwd!, "add", "shared.txt");
          await gitIn(input.cwd!, "commit", "-q", "--no-edit");
          return fixResult();
        },
      );
      const run = await engine(runner).processNext();
      expect(runner.fixInputs[0]!.prompt).toContain(`feature branch \`${FEATURE}\``);
      expect(run!.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("targets base when the parent carries the opt-out label, and for a task without a parent", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" }, "TASK-P": { labels: ["no-feature-branch"] } };
      queue("TASK-P.1");
      const optedOut = await engine(new FakeRunner(() => okResult({ sessionId: "s1" }))).processNext();
      expect(optedOut!.targetBranch).toBe("main");
      const top = queue("TASK-TOP");
      const finished = await engine(new FakeRunner(() => okResult({ sessionId: "s2" }))).processNext();
      expect(finished!.id).toBe(top.id);
      expect(finished!.targetBranch).toBe("main");
      expect(await gitOut(repo, ["branch", "--list", "feature/*"])).toBe("");
    });
  });

  describe("feature merge run (a parent's own run)", () => {
    const FEATURE = "feature/TASK-P";
    /** A feature branch holding one subtask commit, forked from main. */
    const makeFeature = async (file = "sub.txt", text = "sub\n"): Promise<void> => {
      await gitIn(repo, "checkout", "-q", "-b", FEATURE);
      await commit(repo, file, text);
      await gitIn(repo, "checkout", "-q", "main");
    };
    const approve = async (runId: number): Promise<Run> => {
      const e = engine(new FakeRunner());
      await e.approveRun(runId, "op");
      e.start();
      await e.idle();
      await e.stop();
      return store.getRun(runId)!;
    };

    it("starts from the feature tip, skips implement, syncs main, verifies the combined diff, and approve merges and deletes the feature branch", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      await makeFeature();
      await commit(repo, "main-only.txt", "m\n");
      const run = queue("TASK-P");
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();

      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(finished!.featureBranch).toBe(FEATURE);
      expect(finished!.targetBranch).toBe("main");
      expect(runner.inputs).toHaveLength(0);
      expect(rolesOf(run.id, 1)).toEqual(["claim", "worktree", "prepare", "sync", "verify", "review", "evidence"]);
      const wt = finished!.worktreePath!;
      expect(await readFile(join(wt, "sub.txt"), "utf8")).toBe("sub\n");
      expect(await readFile(join(wt, "main-only.txt"), "utf8")).toBe("m\n");
      expect(finished!.baseSha).toBe(await rev(repo, "main"));
      const prompt = runner.verifyInputs[0]!.prompt;
      expect(prompt).toContain("Do the thing");
      expect(prompt).toContain("TASK-P.1: Title TASK-P.1");
      expect(prompt).toContain("sub.txt");
      expect(prompt).not.toContain("main-only.txt");
      expect(runner.reviewInputs[0]!.prompt).toContain("TASK-P.1: Title TASK-P.1");

      const done = await approve(run.id);
      expect(done.state).toBe(RUN_STATE.done);
      expect((await gitOut(repo, ["log", "-1", "--first-parent", "--format=%s", "main"])).trim()).toBe("Merge TASK-P: Title TASK-P");
      expect(await gitOut(repo, ["branch", "--list", FEATURE])).toBe("");
      expect(backlog.summaries[0]!.text).toContain("- TASK-P.1: Title TASK-P.1");
      expect(backlog.comments.at(-1)!.text).toContain(`feature branch ${FEATURE} deleted`);
      expect(store.listEvents({ projectId: project.id }).some((e) => e.kind === "run.featureBranchFinished")).toBe(true);
    });

    it("runs no plan step for a parent's feature merge run started by the trigger", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      await makeFeature();
      const run = queueUnclaimed("TASK-P");
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();

      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(runner.planInputs).toHaveLength(0);
      expect(rolesOf(run.id, 1)).toEqual(["worktree", "prepare", "claim", "sync", "verify", "review", "evidence"]);
    });

    it("starts a fresh fix session with the conflict text, the parent task and the subtasks", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      await makeFeature("shared.txt", "theirs\n");
      await commit(repo, "shared.txt", "main\n");
      queue("TASK-P");
      const runner = new FakeRunner(undefined, undefined, undefined, async (input) => {
        await writeFile(join(input.cwd!, "shared.txt"), "both\n");
        await gitIn(input.cwd!, "add", "shared.txt");
        await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        return fixResult();
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(runner.fixInputs).toHaveLength(1);
      const fix = runner.fixInputs[0]!;
      expect(fix.resumeSessionId).toBeUndefined();
      expect(fix.prompt).toContain("shared.txt");
      expect(fix.prompt).toContain("Do the thing");
      expect(fix.prompt).toContain("TASK-P.1: Title TASK-P.1");
    });

    it("keeps the feature branch and names the unmerged commits when its tip is not in the merge", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      await makeFeature();
      const run = queue("TASK-P");
      await engine(new FakeRunner()).processNext();
      await gitIn(repo, "checkout", "-q", FEATURE);
      await commit(repo, "late.txt", "late\n");
      await gitIn(repo, "checkout", "-q", "main");
      const done = await approve(run.id);
      expect(done.state).toBe(RUN_STATE.done);
      expect(await gitOut(repo, ["branch", "--list", FEATURE])).toContain(FEATURE);
      expect(backlog.comments.at(-1)!.text).toContain("kept");
      expect(backlog.comments.at(-1)!.text).toContain("late.txt");
      expect(backlog.comments.at(-1)!.text).not.toContain("sub.txt");
    });

    it("gives a parent whose subtasks are all archived a feature merge run when its feature branch exists", async () => {
      await makeFeature();
      queue("TASK-P");
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      expect(finished!.featureBranch).toBe(FEATURE);
      expect(runner.inputs).toHaveLength(0);
      expect(await readFile(join(finished!.worktreePath!, "sub.txt"), "utf8")).toBe("sub\n");
    });

    it("starts a fresh fix session with the review text when the review blocks", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      await makeFeature();
      queue("TASK-P");
      let reviews = 0;
      const runner = new FakeRunner(undefined, undefined, () => (++reviews === 1 ? okResult({ sessionId: "sess-review", output: { ok: true, value: { review: "## Review\nBlocking finding B.", blocking: true, summary: "B" } } }) : cleanReviewResult()), () => fixResult());
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(runner.fixInputs).toHaveLength(1);
      expect(runner.fixInputs[0]!.resumeSessionId).toBeUndefined();
      expect(runner.fixInputs[0]!.prompt).toContain("TASK-P.1: Title TASK-P.1");
      expect(runner.fixInputs[0]!.prompt).toContain("Do the thing");
    });

    it("does not delete the feature branch again when a restart finds the close-out event", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" } };
      await makeFeature();
      const run = queue("TASK-P");
      await engine(new FakeRunner()).processNext();
      const done = await approve(run.id);
      expect(done.state).toBe(RUN_STATE.done);
      const events = () => store.listEvents({ projectId: project.id }).filter((e) => e.kind === "run.featureBranchFinished").length;
      expect(events()).toBe(1);
      // A branch recreated after the close-out stays: the stored event, not the branch, decides.
      await gitIn(repo, "branch", FEATURE);
      store.updateRun(run.id, { state: RUN_STATE.merging });
      const e = engine(new FakeRunner());
      e.start();
      e.kick();
      await e.idle();
      await e.stop();
      expect(events()).toBe(1);
      expect(await gitOut(repo, ["branch", "--list", FEATURE])).toContain(FEATURE);
    });

    it("runs a parent with the opt-out label as an ordinary task", async () => {
      backlog.taskLinks = { "TASK-P.1": { parentTaskId: "TASK-P" }, "TASK-P": { labels: ["no-feature-branch"] } };
      queue("TASK-P");
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      expect(finished!.featureBranch).toBeNull();
      expect(runner.inputs).toHaveLength(1);
    });
  });

  it("merges base into the run branch with a merge commit, reruns setup, and shows only the run's own changes", async () => {
    const run = queue("TASK-S1");
    const runner = new FakeRunner(implementing(["own.txt", "own\n"], [["base.txt", "base\n"], ["backlog/tasks/base-note.md", "note\n"]]));
    const finished = await engine(runner, SETUP).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    const wt = finished!.worktreePath!;
    expect(await mergeCount(wt)).toBe(1);
    expect((await gitOut(wt, ["rev-list", "--parents", "-n", "1", "HEAD"])).trim().split(" ")).toHaveLength(3);
    expect((await gitOut(wt, ["log", "-1", "--format=%s"])).trim()).toBe("Merge main into factory/TASK-S1-r1");
    expect(await readFile(join(wt, "base.txt"), "utf8")).toBe("base\n");
    expect(await readFile(join(wt, "own.txt"), "utf8")).toBe("own\n");
    expect(finished!.baseSha).toBe(await rev(repo, "main"));
    expect(await setupRuns(wt)).toBe(2);
    expect(syncOutput(run.id, 1)).toMatchObject({ status: "merged", setupRan: true, to: finished!.baseSha });
    expect(rolesOf(run.id, 1)).toEqual(["claim", "worktree", "prepare", "implement", "sync", "verify", "review", "evidence"]);

    // Own changes only: the verify prompt, the run diff and the evidence diffstat leave out what base brought in.
    expect(runner.verifyInputs[0]!.prompt).toContain("own.txt");
    expect(runner.verifyInputs[0]!.prompt).not.toContain("base.txt");
    const diff = await diffRun({ mainCheckout: repo, branch: finished!.branch!, targetBranch: "main", baseSha: finished!.baseSha! });
    expect(diff.files.map((f) => f.path)).toEqual(["own.txt"]);
    const diffstat = await readFile(join(evidenceOutputDir(home, run.id), "factory", "diffstat.txt"), "utf8");
    expect(diffstat).toContain("own.txt");
    expect(diffstat).not.toContain("base.txt");
    // Base's own backlog files are not mistaken for agent edits.
    expect(store.listEvents({ projectId: project.id }).some((e) => e.kind === "run.backlogReverted")).toBe(false);
  });

  it("changes nothing when base has not moved: no commit, no setup, a recorded step", async () => {
    const run = queue("TASK-S2");
    let head = "";
    const runner = new FakeRunner(async (input) => {
      await commit(input.cwd!, "own.txt", "own\n");
      head = await rev(input.cwd!, "HEAD");
      return okResult({ sessionId: "sess-implement" });
    });
    const { logger, lines } = recordingLogger();
    const finished = await engine(runner, SETUP, undefined, undefined, { logger }).processNext();

    expect(await rev(finished!.worktreePath!, "HEAD")).toBe(head);
    expect(await mergeCount(finished!.worktreePath!)).toBe(0);
    expect(await setupRuns(finished!.worktreePath!)).toBe(1);
    expect(syncOutput(run.id, 1)).toMatchObject({ status: "unchanged", setupRan: false });
    expect(finished!.baseSha).toBe(await rev(repo, "main"));
    expect(lines.filter((l) => l.fields.step === "sync").map((l) => l.message)).toEqual([ENGINE_LOG.stepStarted, ENGINE_LOG.stepEnded]);
  });

  it("does not repeat a finished sync after a restart", async () => {
    const run = queue("TASK-S3");
    let first: RunEngine | undefined;
    const stoppingVerify = async () => {
      await first!.stop();
      return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
    };
    first = engine(new FakeRunner(implementing(["own.txt", "own\n"], [["base.txt", "base\n"]]), stoppingVerify), SETUP);
    await first.processNext();
    expect(store.getRun(run.id)).toMatchObject({ state: RUN_STATE.verify });

    const finished = await engine(new FakeRunner(), SETUP).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(store.listSteps(run.id, 1).filter((s) => s.role === "sync")).toHaveLength(1);
    expect(await mergeCount(finished!.worktreePath!)).toBe(1);
    expect(await setupRuns(finished!.worktreePath!)).toBe(2);
  });

  it("makes no second merge commit when a restart interrupts the sync after the merge, and repairs the diff base", async () => {
    const run = queueApproved("TASK-S4");
    // The setup log sits outside the worktree: the seeded interruption comes after verify took its baseline.
    const setupLog = join(home, "s4-setup.log");
    const outsideSetup = { worktree: { setup: [`echo setup >> ${setupLog}`] } };
    let first: RunEngine | undefined;
    const stoppingVerify = async () => {
      await first!.stop();
      return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
    };
    first = engine(new FakeRunner(implementing(["own.txt", "own\n"], [["base.txt", "base\n"]]), stoppingVerify), outsideSetup);
    await first.processNext();
    const merged = store.getRun(run.id)!;
    const forkPoint = (syncOutput(run.id, 1) as { from: string }).from;
    // The process died after the merge commit but before the step ended and the diff base moved.
    const syncStep = store.listSteps(run.id, 1).find((s) => s.role === "sync")!;
    store.updateStep(syncStep.id, { state: STEP_STATE.running });
    store.updateRun(run.id, { state: RUN_STATE.sync, baseSha: forkPoint });
    const headBefore = await rev(merged.worktreePath!, "HEAD");

    const finished = await engine(new FakeRunner(), outsideSetup).processNext();
    expect(backlog.comments.at(-1)!.text).not.toContain("blocked");
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(await mergeCount(finished!.worktreePath!)).toBe(1);
    expect(await rev(finished!.worktreePath!, "HEAD")).toBe(headBefore);
    expect(finished!.baseSha).toBe(await rev(repo, "main"));
    expect(store.listSteps(run.id, 1).filter((s) => s.role === "sync").map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    expect((await readFile(setupLog, "utf8")).split("\n").filter(Boolean)).toHaveLength(3);
  });

  describe("conflicts", () => {
    const conflicting = () => implementing(["conflict.txt", "mine\n"], [["conflict.txt", "theirs\n"]]);

    it("leaves the markers, resolves them in a fix round that does not use up review.maxFixRounds, then verifies and reviews", async () => {
      const run = queue("TASK-S5");
      let fixCalls = 0;
      const seen: { markers?: string; prompt?: string; roleSteps?: string[] } = {};
      const fix = async (input: SessionRunInput) => {
        if (fixCalls++ === 0) {
          seen.markers = await readFile(join(input.cwd!, "conflict.txt"), "utf8");
          seen.prompt = input.prompt;
          await writeFile(join(input.cwd!, "conflict.txt"), "mine\ntheirs\n");
          await gitIn(input.cwd!, "add", "conflict.txt");
          await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        }
        return fixResult();
      };
      const runner = new FakeRunner(conflicting(), undefined, reviews(blocking("A"), clean), fix);
      const finished = await engine(runner, { ...SETUP, review: { maxFixRounds: 1 } }).processNext();

      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(seen.markers).toContain("<<<<<<<");
      expect(seen.prompt).toContain("## Merge conflict to resolve");
      expect(seen.prompt).toContain("- conflict.txt");
      expect(seen.prompt).toContain("git commit --no-edit");
      expect(runner.fixInputs[0]!.resumeSessionId).toBe("sess-implement");
      expect(rolesOf(run.id, 1)).toEqual(["claim", "worktree", "prepare", "implement", "sync"]);
      expect(syncOutput(run.id, 1)).toMatchObject({ status: "conflict", files: ["conflict.txt"] });
      expect(rolesOf(run.id, 2)).toEqual(["fix", "sync", "verify", "review"]);
      // The conflict round did not use up the one automatic round, so the blocking review still got its fix round.
      expect(roundStarts(run.id).map((r) => [r.round, r.from, r.fix.source])).toEqual([
        [2, "fix", "conflict"],
        [3, "fix", "review"],
      ]);
      const conflictNote = store.listStatements(run.id).find((r) => r.kind === "note" && r.author === "factory")!;
      expect(roundStarts(run.id)[0]!.fix).toEqual({ source: "conflict", statements: [conflictNote.ref] });
      expect(conflictNote).toMatchObject({ next: "fix", round: 2, data: { source: "conflict" } });
      expect(conflictNote.body).toContain("- conflict.txt");
      expect(rolesOf(run.id, 3)).toEqual(["fix", "sync", "verify", "review", "evidence"]);
      expect(syncOutput(run.id, 2)).toMatchObject({ status: "unchanged", setupRan: true });
      expect(await readFile(join(finished!.worktreePath!, "conflict.txt"), "utf8")).toBe("mine\ntheirs\n");
      expect(await mergeCount(finished!.worktreePath!)).toBe(1);
      expect(finished!.baseSha).toBe(await rev(repo, "main"));
      expect(await setupRuns(finished!.worktreePath!)).toBe(2);
    });

    it("resolves the conflict a refused merge hit when the operator asks: fix with the comment, sync, verify, review, then approving merges again", async () => {
      const run = queue("TASK-S9");
      const seen: { prompt?: string; markers?: string } = {};
      const fix = async (input: SessionRunInput) => {
        seen.prompt = input.prompt;
        seen.markers = await readFile(join(input.cwd!, "conflict.txt"), "utf8");
        await writeFile(join(input.cwd!, "conflict.txt"), "mine\ntheirs\n");
        await gitIn(input.cwd!, "add", "conflict.txt");
        await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        return fixResult();
      };
      const runner = new FakeRunner(implementing(["conflict.txt", "mine\n"]), undefined, undefined, fix);
      const settled = await engine(runner, { review: { maxFixRounds: 0 } }).processNext();
      expect(settled!.state).toBe(RUN_STATE.awaitingHuman);

      await commit(repo, "conflict.txt", "theirs\n");
      const approver = engine(runner);
      await approver.approveRun(run.id, "web");
      approver.start();
      await approver.idle();
      await approver.stop();
      expect(store.getRun(run.id)).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 1 });
      expect((store.latestStepOutput(run.id, "merge", STEP_STATE.done) as { reason: string }).reason).toBe("conflict");

      const resolver = engine(runner);
      await resolver.resolveMergeConflicts(run.id, "keep both sides", "web");
      const finished = await resolver.processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(seen.markers).toContain("<<<<<<<");
      expect(seen.prompt).toContain("## Merge conflict to resolve");
      expect(seen.prompt).toContain("- conflict.txt");
      expect(seen.prompt).toContain("Operator's guidance on combining the two sides:\nkeep both sides");
      expect(seen.prompt!.split("keep both sides")).toHaveLength(2);
      expect(rolesOf(run.id, 2)).toEqual(["fix", "sync", "verify", "review", "evidence"]);
      expect(syncOutput(run.id, 2)).toMatchObject({ status: "unchanged" });
      expect(roundStarts(run.id).map((r) => [r.round, r.from, r.fix.source])).toEqual([[2, "fix", "conflict"]]);

      await commit(repo, "later.txt", "later\n");
      const second = engine(runner);
      await second.approveRun(run.id, "web");
      second.start();
      await second.idle();
      await second.stop();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.done);
      expect(await readFile(join(repo, "conflict.txt"), "utf8")).toBe("mine\ntheirs\n");
    });

    it("does not use up review.maxFixRounds: with a limit of 1, a blocking review after the operator's conflict round still gets its automatic round", async () => {
      const run = queue("TASK-S11");
      let fixCalls = 0;
      const fix = async (input: SessionRunInput) => {
        if (fixCalls++ === 0) {
          await writeFile(join(input.cwd!, "conflict.txt"), "mine\ntheirs\n");
          await gitIn(input.cwd!, "add", "conflict.txt");
          await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        }
        return fixResult();
      };
      const runner = new FakeRunner(implementing(["conflict.txt", "mine\n"]), undefined, reviews(clean, blocking("A"), clean), fix);
      const config = { ...SETUP, review: { maxFixRounds: 1 } };
      await engine(runner, config).processNext();
      await commit(repo, "conflict.txt", "theirs\n");
      const approver = engine(runner, config);
      await approver.approveRun(run.id, "web");
      approver.start();
      await approver.idle();
      await approver.stop();
      const resolver = engine(runner, config);
      await resolver.resolveMergeConflicts(run.id, "", "web");
      const finished = await resolver.processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 3 });
      expect(roundStarts(run.id).map((r) => [r.round, r.fix.source])).toEqual([
        [2, "conflict"],
        [3, "review"],
      ]);
    });

    it("blocks an operator-started conflict round that commits the markers, naming the files the request recorded", async () => {
      const run = queue("TASK-S10");
      const fix = async (input: SessionRunInput) => {
        await gitIn(input.cwd!, "add", "-A");
        await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        return fixResult();
      };
      const runner = new FakeRunner(implementing(["conflict.txt", "mine\n"]), undefined, undefined, fix);
      await engine(runner).processNext();
      await commit(repo, "conflict.txt", "theirs\n");
      const approver = engine(runner);
      await approver.approveRun(run.id, "web");
      approver.start();
      await approver.idle();
      await approver.stop();
      const resolver = engine(runner);
      await resolver.resolveMergeConflicts(run.id, "", "cli");
      const finished = await resolver.processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      const comment = backlog.comments.at(-1)!.text;
      expect(comment).toContain("conflict markers remain");
      expect(comment).toContain("conflict.txt");
    });

    it("runs the conflict fix even when review.maxFixRounds is 0", async () => {
      const run = queue("TASK-S6");
      const fix = async (input: SessionRunInput) => {
        await writeFile(join(input.cwd!, "conflict.txt"), "merged\n");
        await gitIn(input.cwd!, "add", "conflict.txt");
        await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        return fixResult();
      };
      const finished = await engine(new FakeRunner(conflicting(), undefined, reviews(blocking("A")), fix), { review: { maxFixRounds: 0 } }).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(rolesOf(run.id, 2)).toEqual(["fix", "sync", "verify", "review", "evidence"]);
    });

    it("starts the fix round again after a restart between the recorded conflict and the round start", async () => {
      const run = queue("TASK-S7");
      const runner = new FakeRunner(conflicting(), undefined, undefined, async (input) => {
        await writeFile(join(input.cwd!, "conflict.txt"), "merged\n");
        await gitIn(input.cwd!, "add", "conflict.txt");
        await gitIn(input.cwd!, "commit", "-q", "--no-edit");
        return fixResult();
      });
      let calls = 0;
      const eng = engine(runner);
      // Stop the first engine right as the conflict round would start: its fix session never runs.
      const original = eng.startRound.bind(eng);
      let stopped: Promise<void> | undefined;
      eng.startRound = (...args: Parameters<RunEngine["startRound"]>) => {
        if (calls++ === 0) stopped = eng.stop();
        return original(...args);
      };
      await eng.processNext();
      await stopped;
      expect(store.getRun(run.id)).toMatchObject({ round: 1, state: RUN_STATE.sync });
      const finished = await engine(runner).processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(store.listSteps(run.id, 1).filter((s) => s.role === "sync")).toHaveLength(1);
    });

    const unresolved: Array<[string, (cwd: string) => Promise<void>, string]> = [
      ["leaves the merge in progress", async () => {}, "the merge is still in progress"],
      [
        "commits the conflict markers",
        async (cwd) => {
          await gitIn(cwd, "add", "-A");
          await gitIn(cwd, "commit", "-q", "--no-edit");
        },
        "conflict markers remain",
      ],
      ["aborts the merge", (cwd) => gitIn(cwd, "merge", "--abort").then(() => undefined), "the merge commit was not made"],
    ];
    it.each(unresolved)("blocks the run naming the conflicted files when the fix %s", async (_name, act, detail) => {
      const run = queue("TASK-S8");
      const runner = new FakeRunner(conflicting(), undefined, undefined, async (input) => {
        await act(input.cwd!);
        return fixResult();
      });
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      const comment = backlog.comments.at(-1)!.text;
      expect(comment).toContain("blocked: sync");
      expect(comment).toContain(detail);
      expect(comment).toContain("conflict.txt");
      expect(runner.verifyInputs).toHaveLength(0);
      expect(store.listSteps(run.id, 2).map((s) => [s.role, s.state])).toEqual([
        ["fix", "done"],
        ["sync", "failed"],
      ]);
    });
  });
});

describe("plan step", () => {
  const planSteps = (runId: number) => store.listSteps(runId).filter((s) => s.role === "plan");
  const transitionsOf = (runId: number) =>
    store
      .listEvents({ projectId: project.id })
      .reverse()
      .filter((e) => e.kind === "run.stateChanged" && (e.payload as { runId: number }).runId === runId)
      .map((e) => (e.payload as { to: string }).to);

  it("plans in the run worktree after prepare, parks in awaiting-plan and leaves the task unclaimed", async () => {
    const run = queueUnclaimed("TASK-P1");
    const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, (input) => {
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.plan);
      expect(store.getStep(input.stepId)!.state).toBe(STEP_STATE.running);
      return planResult();
    });
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingPlan);
    expect(store.listSteps(run.id).map((s) => [s.role, s.state])).toEqual([
      ["worktree", "done"],
      ["prepare", "done"],
      ["plan", "done"],
    ]);
    expect(transitionsOf(run.id)).toEqual(["worktree", "prepare", "plan", "awaiting-plan"]);
    expect(runner.inputs).toHaveLength(0);
    expect(runner.planInputs).toHaveLength(1);
    expect(runner.planInputs[0]!.cwd).toBe(finished!.worktreePath);
    expect(runner.planInputs[0]!.tools).toEqual(["Read", "Grep", "Glob"]);
    expect(runner.planInputs[0]!.prompt).toContain("Plan TASK-P1");
    expect(runner.planInputs[0]!.prompt).toContain("The operator approves spending up to $2 in each verify session on live checks");
    expect(backlog.statuses).toEqual([]);
    expect(backlog.comments).toEqual([
      { taskId: "TASK-P1", text: `executor: factory\nrun: ${run.id}\nplan: waiting for approval`, author: "factory" },
    ]);
  });

  it("states the project's verify.liveCheckUsd in the plan prompt", async () => {
    queueUnclaimed("TASK-P9");
    const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, () => planResult());
    await engine(runner, { verify: { liveCheckUsd: 5 } }).processNext();
    expect(runner.planInputs[0]!.prompt).toContain("The operator approves spending up to $5 in each verify session on live checks");
  });

  it("is not picked up again while it waits for approval", async () => {
    queueUnclaimed("TASK-P2");
    const eng = engine(new FakeRunner());
    await eng.processNext();
    expect(eng.nextRun()).toBeUndefined();
    expect(await eng.processNext()).toBeNull();
  });

  it("stores the plan output with the context paths that are missing from the worktree", async () => {
    const run = queueUnclaimed("TASK-P3");
    const created = await engine(
      new FakeRunner(() => okResult(), undefined, undefined, undefined, async (input) => {
        await writeFile(join(input.cwd, "present.md"), "x\n");
        await symlink("/etc", join(input.cwd, "outside"));
        return planResult({
          context: [
            { path: "present.md", why: "it exists" },
            { path: "gone/file.ts", why: "does not exist" },
            { path: "outside/hosts", why: "reaches outside through a link" },
          ],
        });
      }),
    ).processNext();
    expect(created!.state).toBe(RUN_STATE.awaitingPlan);
    expect(store.latestStepOutput(run.id, "plan", STEP_STATE.done)).toMatchObject({
      implementationPlan: "1. Do the thing",
      verificationPlan: "### AC1\nWill run the tests",
      existingPlan: { verdict: "none", reason: "the task has no plan" },
      context: [
        { path: "present.md", why: "it exists" },
        { path: "gone/file.ts", why: "does not exist" },
        { path: "outside/hosts", why: "reaches outside through a link" },
      ],
      missingContext: ["gone/file.ts", "outside/hosts"],
    });
  });

  it("stores the scenarios and methods of the verification plan and gives them to the verify prompt", async () => {
    const scenarios = [{ name: "Empty list", spec: "the page shows the empty message", steps: ["open the page", "see the empty message"] }];
    const expectedMethods = [{ kind: "ac", number: 1, method: "observed" }];
    const run = queueUnclaimed("TASK-P3B");
    const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, () => planResult({ scenarios, expectedMethods }));
    await engine(runner).processNext();
    expect(runner.planInputs[0]!.prompt).toContain("`expectedMethods`");
    const stored = store.latestStepOutput(run.id, "plan", STEP_STATE.done) as { verificationPlan: string };
    const parsed = planStepOutputSchema.parse(stored);
    expect(parsed.scenarios).toEqual(scenarios);
    expect(parsed.expectedMethods).toEqual(expectedMethods);
    const verifyPrompt = buildVerifyPrompt({ task: { id: "TASK-P3B", title: "t", acceptanceCriteria: [], definitionOfDone: [] } as never, evidenceDir: "/e", baseSha: "abc", liveCheckUsd: 2, diff: "", verificationPlan: verificationPlanMarkdown(parsed) });
    expect(verifyPrompt).toContain("### Scenarios");
    expect(verifyPrompt).toContain("- AC 1: observed");
  });

  it("drops expected methods that name an item the task will not have or name one twice", async () => {
    const run = queueUnclaimed("TASK-P3C");
    const expectedMethods = [
      { kind: "ac", number: 1, method: "observed" },
      { kind: "ac", number: 1, method: "read" },
      { kind: "ac", number: 5, method: "test" },
    ];
    await engine(new FakeRunner(() => okResult(), undefined, undefined, undefined, () => planResult({ scenarios: [], expectedMethods }))).processNext();
    const stored = planStepOutputSchema.parse(store.latestStepOutput(run.id, "plan", STEP_STATE.done));
    expect(stored.expectedMethods).toEqual([{ kind: "ac", number: 1, method: "observed" }]);
  });

  it("parks in awaiting-plan when one context path is invalid, keeping the usable paths and storing the rejected ones", async () => {
    const run = queueUnclaimed("TASK-P3B");
    const evidenceFile = join(evidenceOutputDir(home, run.id), "a.md");
    const context = [
      { path: "present.md", why: "it exists" },
      { path: evidenceFile, why: "evidence of an earlier run" },
      { path: "/etc/passwd", why: "absolute" },
      { path: "../out", why: "escapes" },
    ];
    expect(planOutputSchema.safeParse((planResult({ context, scenarios: [{ name: "S", spec: "s", steps: ["x"] }], expectedMethods: [] }).output as { value: unknown }).value).success).toBe(true);
    const created = await engine(
      new FakeRunner(() => okResult(), undefined, undefined, undefined, async (input) => {
        await writeFile(join(input.cwd, "present.md"), "x\n");
        await mkdir(dirname(evidenceFile), { recursive: true });
        await writeFile(evidenceFile, "x\n");
        return planResult({ context, scenarios: [{ name: "S", spec: "s", steps: ["x"] }], expectedMethods: [] });
      }),
    ).processNext();
    expect(created!.state).toBe(RUN_STATE.awaitingPlan);
    const stored = store.latestStepOutput(run.id, "plan", STEP_STATE.done) as Record<string, unknown>;
    expect(stored.context).toEqual([context[0], context[1]]);
    expect(stored.rejectedContext).toEqual([
      { path: "/etc/passwd", reason: "absolute path outside the worktree and the run evidence folders" },
      { path: "../out", reason: "leaves the worktree through .." },
    ]);
    expect(stored.missingContext).toEqual([]);
    expect(backlog.comments.at(-1)!.text).toContain("plan: waiting for approval");
  });

  it("still parks in awaiting-plan when the agent judges the existing plan sufficient", async () => {
    backlog.implementationPlan = "## Run 3 verification plan\n\nold plan\n\n<!-- factory:end run 3 plan -->";
    const run = queueUnclaimed("TASK-P4");
    const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, () =>
      planResult({ existingPlan: { verdict: "sufficient", reason: "it covers every criterion" } }),
    );
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingPlan);
    expect(store.latestStepOutput(run.id, "plan", STEP_STATE.done)).toMatchObject({ existingPlan: { verdict: "sufficient" } });
    expect(runner.inputs).toHaveLength(0);
    expect(backlog.statuses).toEqual([]);
    const prompt = runner.planInputs[0]!.prompt;
    expect(prompt).toContain("## Previous run 3: plan written by an earlier factory run");
    expect(prompt).not.toContain("## Run 3 verification plan");
  });

  it("uses models.plan, falling back to the implement model, and the run's budgets and limits", async () => {
    const withPlan = new FakeRunner();
    queueUnclaimed("TASK-P5");
    await engine(withPlan, { models: { implement: "m-impl", review: "m-rev", plan: "m-plan" }, budgets: { perRunUsd: 3, perStepTurns: 7, perStepMinutes: 2 } }).processNext();
    expect(withPlan.planInputs[0]!.model).toBe("m-plan");
    expect(withPlan.planInputs[0]!.limits).toMatchObject({ maxTurns: 7, maxBudgetUsd: 3, wallClockMs: 120_000 });
    const fallback = new FakeRunner();
    queueUnclaimed("TASK-P5B");
    await engine(fallback, { models: { implement: "m-impl", review: "m-rev" } }).processNext();
    expect(fallback.planInputs[0]!.model).toBe("m-impl");
  });

  it("counts the plan step's cost against the run budget and blocks when it is spent", async () => {
    const run = queueUnclaimed("TASK-P6");
    const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, (input) => {
      store.updateStep(input.stepId, { costUsd: 0.7 });
      return planResult();
    });
    await engine(runner).processNext();
    expect(store.getRunCostUsd(run.id)).toBeCloseTo(0.7);

    const spent = queueUnclaimed("TASK-P6B");
    const spentRunner = new FakeRunner();
    const finished = await engine(spentRunner, { budgets: { perRunUsd: 0.5 } }, undefined, undefined, {
      createWorktree: async (options) => {
        const wt = await (await import("../git/worktrees.js")).createRunWorktree(options);
        store.updateStep(store.createStep({ runId: spent.id, role: "worktree", state: STEP_STATE.done }).id, { costUsd: 0.6 });
        return wt;
      },
    }).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toContain("run budget");
    expect(spentRunner.planInputs).toHaveLength(0);
  });

  it("blocks without a claim when the plan session returns no valid plan", async () => {
    const run = queueUnclaimed("TASK-P7");
    const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, () =>
      okResult({ output: { ok: false, kind: "schema_mismatch", message: "missing verificationPlan" } }),
    );
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toContain("did not return a valid plan");
    expect(backlog.statuses).toEqual([]);
    expect(backlog.comments.at(-1)!.text).toBe(
      `executor: factory\nrun: ${run.id}\nblocked: plan\nreason: the plan session did not return a valid plan (missing verificationPlan)`,
    );
  });

  it("comments the run id and executor when the run blocks before the claim", async () => {
    const run = queueUnclaimed("TASK-P8");
    const finished = await engine(new FakeRunner(), { worktree: { setup: ["exit 3"] } }).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.statuses).toEqual([]);
    expect(backlog.comments).toHaveLength(1);
    expect(backlog.comments[0]!.text).toContain("executor: factory");
    expect(backlog.comments[0]!.text).toContain(`run: ${run.id}`);
    expect(backlog.comments[0]!.text).toContain("blocked: prepare");
  });

  describe("questions", () => {
    const askThenPlan = () => {
      let calls = 0;
      return new FakeRunner(() => okResult(), undefined, undefined, undefined, async (input) => {
        calls++;
        if (calls === 1) {
          await askOperator(input, "Which database?");
          return okResult({ sessionId: "sess-plan-ask", resultText: "waiting" });
        }
        return planResult();
      });
    };

    it("tells a question during the plan step apart from a plan waiting for approval, and resumes after the reply", async () => {
      const run = queueUnclaimed("TASK-P9");
      const runner = askThenPlan();
      const eng = engine(runner);
      const asked = await eng.processNext();

      expect(asked!.state).toBe(RUN_STATE.awaitingHuman);
      expect(planSteps(run.id).map((s) => s.state)).toEqual([STEP_STATE.asked]);
      expect(replyableQuestions(store, asked!)).toHaveLength(1);
      expect(backlog.comments.at(-1)!.text).toBe(`executor: factory\nrun: ${run.id}\nquestion: Which database?`);
      expect(backlog.statuses).toEqual([]);

      await eng.reply(run.id, "sqlite");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.plan);
      eng.start();
      await eng.idle();
      await eng.stop();

      const parked = store.getRun(run.id)!;
      expect(parked.state).toBe(RUN_STATE.awaitingPlan);
      expect(replyableQuestions(store, parked)).toEqual([]);
      expect(runner.planInputs).toHaveLength(2);
      expect(runner.planInputs[1]!.resumeSessionId).toBe("sess-plan-ask");
      expect(runner.planInputs[1]!.prompt).toContain("sqlite");
      expect(store.latestStepOutput(run.id, "plan", STEP_STATE.done)).toMatchObject({
        planAnswers: [{ question: "Which database?", reply: "sqlite" }],
      });
      const later = engine(new FakeRunner());
      await expect(later.reply(run.id, "more")).rejects.toThrow(/waiting for plan approval/);
      await expect(later.reply(run.id, "more")).rejects.toMatchObject({ code: "not-waiting" });
      expect(backlog.comments.filter((c) => c.text.includes("plan: waiting for approval"))).toHaveLength(1);
    });
  });

  describe("restarts", () => {
    it("reruns an interrupted plan step, resuming its session with a note", async () => {
      const run = queueUnclaimed("TASK-P10");
      let first = true;
      let eng: RunEngine;
      const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, async () => {
        if (first) {
          first = false;
          await eng.stop();
          return okResult({ sessionId: "sess-plan-1", exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
        }
        return planResult();
      });
      eng = engine(runner);
      await eng.processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.plan);
      expect(planSteps(run.id).map((s) => s.state)).toEqual([STEP_STATE.interrupted]);

      const second = engine(runner);
      const finished = await second.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingPlan);
      expect(planSteps(run.id).map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
      expect(runner.planInputs[1]!.resumeSessionId).toBe("sess-plan-1");
      expect(runner.planInputs[1]!.prompt).toBe(INTERRUPTED_NOTE);
    });

    it("blocks a run whose plan step was interrupted too many times", async () => {
      const run = queueUnclaimed("TASK-P11");
      store.updateRun(run.id, { state: RUN_STATE.plan });
      for (let i = 0; i < MAX_STEP_ATTEMPTS; i++) {
        store.createStep({ runId: run.id, role: "plan", state: STEP_STATE.interrupted });
      }
      store.updateRun(run.id, { worktreePath: "/unused" });
      for (const role of ["worktree", "prepare"]) store.createStep({ runId: run.id, role, state: STEP_STATE.done });
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.blocked);
      expect(finished!.outcome).toContain("plan was interrupted");
      expect(runner.planInputs).toHaveLength(0);
    });

    it("parks a run left in the plan state after its plan step finished, without a second plan session", async () => {
      const run = queueUnclaimed("TASK-P12");
      const runner = new FakeRunner();
      const eng = engine(runner);
      await eng.processNext();
      store.updateRun(run.id, { state: RUN_STATE.plan });
      backlog.comments.length = 0;
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingPlan);
      expect(runner.planInputs).toHaveLength(1);
      expect(backlog.comments).toHaveLength(1);
    });
  });

  it("claims and implements a run whose plan was approved (moved out of awaiting-plan)", async () => {
    const run = queueUnclaimed("TASK-P13");
    const runner = new FakeRunner();
    const eng = engine(runner);
    await eng.processNext();
    store.updateRun(run.id, { state: RUN_STATE.claimed });
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.planInputs).toHaveLength(1);
    expect(store.listSteps(run.id).map((s) => s.role).slice(0, 6)).toEqual(["worktree", "prepare", "plan", "claim", "base-sync", "implement"]);
    expect(backlog.statuses[0]).toEqual({ taskId: "TASK-P13", status: TEST_STATUSES.active });
  });

  it("runs no plan step for a run that was already claimed", async () => {
    queue("TASK-P14");
    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.planInputs).toHaveLength(0);
    expect(store.listSteps(finished!.id).some((s) => s.role === "plan")).toBe(false);
  });

  it("lists plan among the states the engine resumes after a restart", () => {
    expect(RESUMABLE_RUN_STATES).toContain(RUN_STATE.plan);
    expect(RESUMABLE_RUN_STATES).not.toContain(RUN_STATE.awaitingPlan);
  });
});

describe("approvePlan", () => {
  /** Runs a queued run to awaiting-plan with the plan session naming one context path that is missing. */
  async function parked(taskId: string, runnerArg?: FakeRunner) {
    const run = queueUnclaimed(taskId);
    const runner = runnerArg ?? new FakeRunner(() => okResult(), undefined, undefined, undefined, () =>
      planResult({ context: [{ path: "gone/file.ts", why: "does not exist" }] }),
    );
    const eng = engine(runner);
    await eng.processNext();
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingPlan);
    backlog.comments.length = 0;
    return { run, eng, runner };
  }

  it("records the decision, moves the run to claimed and lists the missing context paths in the comment", async () => {
    const { run, eng } = await parked("TASK-A1");
    await eng.approvePlan(run.id, "cli");

    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.claimed);
    expect(store.listDecisions(run.id)).toMatchObject([{ kind: "approve-plan", comment: "plan approved by cli" }]);
    expect(store.listDecisions(run.id)[0]!.at).toBeGreaterThan(0);
    expect(backlog.comments).toEqual([
      {
        taskId: "TASK-A1",
        text: `executor: factory\nrun: ${run.id}\nplan: approved by cli\nmissing context paths:\n- gone/file.ts`,
        author: "factory",
      },
    ]);
    expect(store.listEvents({ projectId: project.id }).some((e) => e.kind === "run.planApproved")).toBe(true);
    await eng.stop();
  });

  it("claims, writes the approved plan, syncs with the current base and implements", async () => {
    const { run, eng, runner } = await parked("TASK-A2");
    // Base moves on while the plan waits.
    await writeFile(join(repo, "later.txt"), "later\n");
    await gitIn(repo, "add", "later.txt");
    await gitIn(repo, "commit", "-q", "-m", "later base commit");
    await eng.approvePlan(run.id, "web");
    const finished = await eng.processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(await readFile(join(finished!.worktreePath!, "later.txt"), "utf8")).toBe("later\n");
    expect(runner.inputs).toHaveLength(1);
    expect(store.listSteps(run.id).map((s) => s.role).slice(0, 6)).toEqual(["worktree", "prepare", "plan", "claim", "base-sync", "implement"]);
    expect(backlog.statuses[0]).toEqual({ taskId: "TASK-A2", status: TEST_STATUSES.active });
    expect(backlog.comments.at(-1)!.text).toContain("starting: implement");
    expect(backlog.plans.length).toBeGreaterThanOrEqual(1);
    expect(backlog.plans[0]!.text).toContain(`## Run ${run.id} verification plan`);
    expect(backlog.plans[0]!.text).toContain("### Implementation plan\n\n1. Do the thing");
    expect(backlog.plans[0]!.text).toContain("### Verification plan\n\n### AC1\nWill run the tests");
  });

  describe("scenario step shoulds", () => {
    const scenarios = [
      { name: "Open the board", spec: "the board lists tasks", steps: ["open it", "reload it"] },
      { name: "Empty board", spec: "the board says it is empty", steps: ["open it with no tasks"] },
    ];
    const withScenarios = (verify?: ConstructorParameters<typeof FakeRunner>[1]) =>
      new FakeRunner(() => okResult(), verify, undefined, undefined, () => planResult({ scenarios, expectedMethods: [{ kind: "ac", number: 1, method: "observed" }] }));
    const stepShoulds = (runId: number) => planStepShoulds(store.listStatements(runId, { kind: STATEMENT_KIND.should }));

    it("writes one should per scenario step when the plan is approved, once, and leaves the task shoulds to verify", async () => {
      const { run, eng } = await parked("TASK-SS1", withScenarios());
      expect(stepShoulds(run.id)).toEqual([]);
      await eng.approvePlan(run.id, "cli");
      expect(stepShoulds(run.id).map((s) => [s.scenario, s.step, s.text])).toEqual([
        ["Open the board", 1, "open it"],
        ["Open the board", 2, "reload it"],
        ["Empty board", 1, "open it with no tasks"],
      ]);
      expect(store.hasShoulds(run.id)).toBe(false);
      store.updateRun(run.id, { state: RUN_STATE.awaitingPlan });
      await eng.approvePlan(run.id, "cli");
      expect(stepShoulds(run.id)).toHaveLength(3);
      await eng.stop();
    });

    it("writes no step shoulds for a plan stored without scenarios", async () => {
      const { run, eng } = await parked("TASK-SS2");
      await eng.approvePlan(run.id, "cli");
      expect(stepShoulds(run.id)).toEqual([]);
      await eng.stop();
    });

    it("lists the step ids in the verify prompt and writes one walkthrough row per step in plan order, with a missing step not reported", async () => {
      const verify = async (input: SessionRunInput) => {
        const runId = store.getStep(input.stepId)!.runId;
        const [first, , third] = stepShoulds(runId);
        const dir = evidenceOutputDir(home, runId);
        await mkdir(join(dir, "shots"), { recursive: true });
        await writeFile(join(dir, "shots/board.txt"), "frame\n");
        return okResult({
          sessionId: "sess-verify",
          output: {
            ok: true,
            value: {
              writeUp: "verified",
              driveGuidance: { found: true, source: "CLAUDE.md" },
              walkthrough: [],
              decisions: [],
              criteria: [],
              checks: [],
              // Out of plan order, with an unknown id, a repeated id and no verdict for the second step.
              stepVerdicts: [
                { should: third!.ref, caption: "", notObserved: "the empty message" },
                { should: "s999", caption: "x", notObserved: "nothing" },
                { should: first!.ref, frame: "shots/board.txt", caption: "the board" },
                { should: first!.ref, caption: "", notObserved: "ignored repeat" },
              ],
            },
          },
        });
      };
      const { run, eng, runner } = await parked("TASK-SS3", withScenarios(verify));
      await eng.approvePlan(run.id, "cli");
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      const refs = stepShoulds(run.id).map((s) => s.ref);
      const prompt = runner.verifyInputs[0]!.prompt;
      for (const ref of refs) expect(prompt).toContain(`- ${ref}: step`);
      expect(prompt).toContain("### Open the board");
      expect(prompt).toContain("In `stepVerdicts`, give exactly one entry");
      const rows = store.listStatements(run.id).filter((st) => st.kind === STATEMENT_KIND.verdict && st.replyTo.some((r) => refs.includes(r)));
      expect(rows.map((r) => [r.replyTo[0], r.status])).toEqual([
        [refs[0], "pass"],
        [refs[1], "not reported"],
        [refs[2], "not reported"],
      ]);
      expect(store.hasShoulds(run.id)).toBe(true);
      const md = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
      const walk = md.slice(md.indexOf("## Walkthrough"));
      expect(walk.indexOf("### Open the board")).toBeLessThan(walk.indexOf("### Empty board"));
      expect(walk).toContain("| open it | [shots/board.txt](shots/board.txt) | the board |");
      expect(walk).toContain(`**Not observed**: ${NOT_REPORTED_STEP_TEXT}`);
      expect(walk).toContain("**Not observed**: the empty message");
      expect(walk).not.toContain("ignored repeat");
      await eng.stop();
    });
  });

  describe("acceptance criteria changes", () => {
    const proposal = { remove: [{ number: 1, text: "It works" }], amend: [{ number: 2, text: "It is fast", newText: "It starts in under a second" }], add: ["It reports errors"] };
    const withCriteria = () =>
      new FakeRunner(() => okResult(), undefined, undefined, undefined, () => planResult({ criteriaChanges: proposal }));
    const texts = () => backlog.acceptanceCriteria.map((c) => c.text);
    beforeEach(() => {
      backlog.acceptanceCriteria = [
        { index: 1, text: "It works", checked: false },
        { index: 2, text: "It is fast", checked: false },
        { index: 3, text: "It is documented", checked: false },
      ];
    });

    it("stores the proposal, leaves the task untouched while the plan waits and lists it in the approval comment", async () => {
      const { run, eng } = await parked("TASK-C1", withCriteria());
      expect(backlog.criteriaEdits).toEqual([]);
      expect(texts()).toEqual(["It works", "It is fast", "It is documented"]);
      const stored = store.latestStepOutput(run.id, "plan", STEP_STATE.done) as { criteriaChanges?: unknown; criteriaRejected?: unknown };
      expect(stored.criteriaChanges).toEqual(proposal);
      expect(stored.criteriaRejected).toEqual([]);
      await eng.approvePlan(run.id, "cli");
      expect(backlog.comments[0]!.text).toContain("acceptance criteria proposed to add:\n- It reports errors");
      expect(backlog.comments[0]!.text).toContain("acceptance criteria proposed to amend:\n- 2. It is fast -> It starts in under a second");
      expect(backlog.comments[0]!.text).toContain("acceptance criteria proposed to remove:\n- 1. It works");
      await eng.stop();
    });

    it("applies the changes at the claim step, in place, and implements against the new criteria", async () => {
      const { run, eng, runner } = await parked("TASK-C2", withCriteria());
      await eng.approvePlan(run.id, "cli");
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(backlog.criteriaEdits).toEqual([{ taskId: "TASK-C2", ...proposal }]);
      expect(texts()).toEqual(["It starts in under a second", "It is documented", "It reports errors"]);
      expect(runner.inputs[0]!.prompt).toContain("It starts in under a second");
      expect(runner.inputs[0]!.prompt).not.toContain("It works");
    });

    it("works from the task as the operator edited it after the plan was made", async () => {
      const { run, eng } = await parked("TASK-C8", withCriteria());
      backlog.acceptanceCriteria = [
        { index: 1, text: "It works", checked: false },
        { index: 2, text: "Operator reworded this", checked: false },
        { index: 3, text: "It is documented", checked: false },
      ];
      await eng.approvePlan(run.id, "cli");
      await eng.processNext();
      expect(texts()).toEqual(["Operator reworded this", "It is documented", "It reports errors"]);
      expect(backlog.comments.some((c) => c.text.includes("acceptance criteria changes not applied") && c.text.includes("2. It is fast -> It starts in under a second"))).toBe(true);
    });

    it("does not touch the task when the run is aborted before approval", async () => {
      const { run, eng } = await parked("TASK-C3", withCriteria());
      await eng.abortRun(run.id, "web");
      expect(backlog.criteriaEdits).toEqual([]);
      expect(texts()).toEqual(["It works", "It is fast", "It is documented"]);
    });

    it("keeps a proposed change that matches no current criterion out of the changes and stores it with the reason", async () => {
      const runner = new FakeRunner(() => okResult(), undefined, undefined, undefined, () =>
        planResult({ criteriaChanges: { remove: [{ number: 1, text: "Something else" }, { number: 7, text: "x" }], amend: [{ number: 2, text: "nope", newText: "y" }], add: [] } }),
      );
      const { run, eng } = await parked("TASK-C4", runner);
      const stored = store.latestStepOutput(run.id, "plan", STEP_STATE.done) as { criteriaChanges?: unknown; criteriaRejected: { number: number; reason: string }[] };
      expect(stored.criteriaChanges).toBeUndefined();
      expect(stored.criteriaRejected.map((r) => r.number)).toEqual([1, 7, 2]);
      expect(stored.criteriaRejected[0]!.reason).toContain("different text");
      await eng.stop();
    });

    it("applies the changes once when the claim step runs again after a crash", async () => {
      const { run, eng } = await parked("TASK-C5", withCriteria());
      await eng.approvePlan(run.id, "cli");
      await eng.processNext();
      const before = texts();
      const claim = store.listSteps(run.id).find((s) => s.role === "claim")!;
      store.updateStep(claim.id, { state: STEP_STATE.running });
      store.updateRun(run.id, { state: RUN_STATE.claimed });
      await eng.processNext();
      expect(texts()).toEqual(before);
      expect(backlog.criteriaEdits).toHaveLength(1);
    });

    it("blocks the run when the write fails and applies the changes once when resumed", async () => {
      const { run, eng, runner } = await parked("TASK-C6", withCriteria());
      backlog.failEditCriteria = "backlog is unavailable";
      await eng.approvePlan(run.id, "cli");
      const blocked = await eng.processNext();
      expect(blocked!.state).toBe(RUN_STATE.blocked);
      expect(runner.inputs).toHaveLength(0);
      expect(backlog.comments.some((c) => c.text.includes("blocked: claim") && c.text.includes("backlog is unavailable"))).toBe(true);
      backlog.failEditCriteria = undefined;
      await eng.resumeRun(run.id, "web");
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(backlog.criteriaEdits).toHaveLength(1);
      expect(texts()).toEqual(["It starts in under a second", "It is documented", "It reports errors"]);
    });

    it("blocks the run when the write is held because the main checkout is off its base branch, and applies it once after resume", async () => {
      const { run, eng, runner } = await parked("TASK-C9", withCriteria());
      backlog.holdEditCriteria = "feature-x";
      await eng.approvePlan(run.id, "cli");
      const blocked = await eng.processNext();
      expect(blocked!.state).toBe(RUN_STATE.blocked);
      expect(runner.inputs).toHaveLength(0);
      expect(backlog.comments.some((c) => c.text.includes("blocked: claim") && c.text.includes("main checkout is on feature-x"))).toBe(true);
      expect(texts()).toEqual(["It works", "It is fast", "It is documented"]);
      backlog.holdEditCriteria = undefined;
      await eng.resumeRun(run.id, "web");
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(backlog.criteriaEdits).toHaveLength(1);
      expect(texts()).toEqual(["It starts in under a second", "It is documented", "It reports errors"]);
    });

    it("shows a sent-back plan its previous proposal", async () => {
      const { run, eng, runner } = await parked("TASK-C7", withCriteria());
      await eng.sendBack(run.id, "make the criteria shorter", "web");
      await eng.processNext();
      const revision = runner.planInputs.at(-1)!.prompt;
      expect(revision).toContain("### Proposed acceptance criteria changes");
      expect(revision).toContain("- add: It reports errors");
      expect(revision).toContain("- amend 2. It is fast -> It starts in under a second");
      expect(backlog.criteriaEdits).toEqual([]);
    });
  });

  it("blocks the run when writing the approved plan text fails, and writes it once resumed", async () => {
    const { run, eng, runner } = await parked("TASK-A10");
    const original = backlog.mergePlan.bind(backlog);
    let failing = true;
    backlog.mergePlan = async (taskId: string, runId: number, text: string) => {
      if (failing) throw new Error("plan write failed");
      return original(taskId, runId, text);
    };
    await eng.approvePlan(run.id, "cli");
    const blocked = await eng.processNext();
    expect(blocked!.state).toBe(RUN_STATE.blocked);
    expect(runner.inputs).toHaveLength(0);
    expect(backlog.statuses).toEqual([]);
    expect(backlog.comments.some((c) => c.text.includes("blocked: claim") && c.text.includes("plan write failed"))).toBe(true);
    failing = false;
    await eng.resumeRun(run.id, "web");
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(backlog.plans.at(0)!.text).toContain("### Implementation plan");
  });

  it("does not set the active status again when the task is already in it", async () => {
    const { run, eng } = await parked("TASK-A3");
    backlog.taskStatus = TEST_STATUSES.active;
    await eng.approvePlan(run.id, "backlog");
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.review]);
    expect(backlog.comments.some((c) => c.text.includes("starting: implement"))).toBe(true);
  });

  it("approves by itself, as backlog, when the task was moved to the active status while the plan was being made", async () => {
    const run = queueUnclaimed("TASK-A4");
    const eng = engine(
      new FakeRunner(undefined, undefined, undefined, undefined, () => {
        backlog.taskStatus = TEST_STATUSES.active;
        return planResult();
      }),
    );
    const first = await eng.processNext();
    expect(first!.state).toBe(RUN_STATE.claimed);
    expect(store.listDecisions(run.id)).toMatchObject([{ kind: "approve-plan", comment: "plan approved by backlog" }]);
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.review]);
  });

  it("does not approve the plan of a retried run whose task is still in the active status", async () => {
    const run = queueUnclaimed("TASK-A6");
    backlog.taskStatus = TEST_STATUSES.active;
    const eng = engine(new FakeRunner());
    const first = await eng.processNext();
    expect(first!.state).toBe(RUN_STATE.awaitingPlan);
    expect(store.listDecisions(run.id)).toEqual([]);
    expect(store.listSteps(run.id).some((s) => s.role === "claim")).toBe(false);
  });

  it("refuses an unknown run, a run in another state and a stopping engine, and changes nothing", async () => {
    const { run, eng } = await parked("TASK-A5");
    await expect(eng.approvePlan(9999, "cli")).rejects.toMatchObject({ name: "ApprovePlanError", code: "not-found" });
    store.updateRun(run.id, { state: RUN_STATE.awaitingHuman });
    await expect(eng.approvePlan(run.id, "cli")).rejects.toMatchObject({ code: "not-awaiting-plan" });
    store.updateRun(run.id, { state: RUN_STATE.blocked });
    await expect(eng.approvePlan(run.id, "cli")).rejects.toMatchObject({ code: "not-awaiting-plan" });
    expect(store.listDecisions(run.id)).toEqual([]);
    expect(backlog.comments).toEqual([]);
    store.updateRun(run.id, { state: RUN_STATE.awaitingPlan });
    await eng.stop();
    await expect(eng.approvePlan(run.id, "cli")).rejects.toMatchObject({ code: "stopping" });
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingPlan);
  });

  it("refuses a second approval of the same plan", async () => {
    const { run, eng } = await parked("TASK-A6");
    await eng.approvePlan(run.id, "cli");
    await expect(eng.approvePlan(run.id, "cli")).rejects.toMatchObject({ code: "not-awaiting-plan" });
    expect(store.listDecisions(run.id)).toHaveLength(1);
    await eng.stop();
  });

  it("aborts a run in awaiting-plan: a decision, a comment and no status write", async () => {
    const { run, eng } = await parked("TASK-A7");
    await eng.abortRun(run.id, "web");
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(store.listDecisions(run.id)).toMatchObject([{ kind: "abort", comment: "aborted by web" }]);
    expect(backlog.comments).toEqual([
      { taskId: "TASK-A7", text: `executor: factory\nrun: ${run.id}\nplan: aborted by web`, author: "factory" },
    ]);
    expect(backlog.statuses).toEqual([]);
  });

  it("does not retry a run in awaiting-plan", async () => {
    const { run, eng } = await parked("TASK-A8");
    await expect(eng.retryRun(run.id, "web")).rejects.toMatchObject({ code: "not-blocked" });
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingPlan);
  });

  it("blocks the run when the sync before implement stops on a conflict", async () => {
    const run = queueUnclaimed("TASK-A9");
    const eng = engine(new FakeRunner());
    await eng.processNext();
    store.updateRun(run.id, { state: RUN_STATE.claimed });
    // An untracked file in the worktree that base now tracks makes the merge refuse.
    const wt = store.getRun(run.id)!.worktreePath!;
    await writeFile(join(wt, "clash.txt"), "mine\n");
    await writeFile(join(repo, "clash.txt"), "theirs\n");
    await gitIn(repo, "add", "clash.txt");
    await gitIn(repo, "commit", "-q", "-m", "base adds clash");
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(store.listSteps(run.id).some((s) => s.role === "implement")).toBe(false);
  });
});


describe("sendBack", () => {
  const codeOf = async (promise: Promise<unknown>) => {
    const err = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(SendBackError);
    return (err as SendBackError).code;
  };
  const implementSession = () => okResult({ sessionId: "sess-impl" });

  /** Runs a queued, approved run to awaiting-human. */
  async function awaiting(taskId: string, config: Record<string, unknown> = { review: { maxFixRounds: 0 } }, runner?: FakeRunner, log?: (message: string) => void) {
    const run = queueApproved(taskId);
    const fake = runner ?? new FakeRunner(implementSession);
    const eng = engine(fake, config, undefined, log);
    await eng.processNext();
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    backlog.comments.length = 0;
    return { run, eng, fake };
  }

  describe("a run waiting for review", () => {
    it("records the comment as a timed decision and starts a human fix round that resumes the implement session", async () => {
      const { run, eng, fake } = await awaiting("TASK-S1");
      const before = Date.now();
      await eng.sendBack(run.id, "  Rename the helper.  ", "web");

      const decisions = store.listDecisions(run.id);
      expect(decisions).toMatchObject([{ kind: "send_back", comment: "Rename the helper." }]);
      expect(decisions[0]!.at).toBeGreaterThanOrEqual(before);
      expect(store.getRun(run.id)).toMatchObject({ round: 2, state: RUN_STATE.fix });
      expect(backlog.comments.at(-1)!.text).toBe(`executor: factory\nrun: ${run.id}\nsent back by: web\nfix round: 2\ncomment: Rename the helper.`);

      const finished = await eng.processNext();
      // review.maxFixRounds is 0: a human send back still runs the fix step.
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(fake.fixInputs).toHaveLength(1);
      expect(fake.fixInputs[0]!.prompt).toContain("Rename the helper.");
      expect(fake.fixInputs[0]!.resumeSessionId).toBe("sess-impl");
      expect(store.listSteps(run.id, 2).map((s) => s.role)).toEqual(["fix", "sync", "verify", "review", "evidence"]);
    });

    it("moves a task in the review status back to the active status when the fix step begins", async () => {
      const { run, eng } = await awaiting("TASK-S1a");
      backlog.taskStatus = TEST_STATUSES.review;
      backlog.statuses.length = 0;
      await eng.sendBack(run.id, "Rename the helper.", "web");
      await eng.processNext();
      expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active, TEST_STATUSES.review]);
    });

    it("leaves a task that is not in the review status alone during the fix step", async () => {
      const { run, eng } = await awaiting("TASK-S1b");
      backlog.taskStatus = "Done";
      backlog.statuses.length = 0;
      await eng.sendBack(run.id, "Rename the helper.", "web");
      await eng.processNext();
      expect(backlog.statuses.map((s) => s.status)).not.toContain(TEST_STATUSES.active);
    });

    it("runs the fix step when moving the task back to the active status fails", async () => {
      const logged: string[] = [];
      const { run, eng, fake } = await awaiting("TASK-S1c", { review: { maxFixRounds: 0 } }, undefined, (m) => logged.push(m));
      backlog.taskStatus = TEST_STATUSES.review;
      const setStatus = backlog.setStatus.bind(backlog);
      backlog.setStatus = async (taskId: string, status: string) => {
        if (status === TEST_STATUSES.active) throw new Error("write failed");
        return setStatus(taskId, status);
      };
      await eng.sendBack(run.id, "Rename the helper.", "web");
      const finished = await eng.processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(fake.fixInputs).toHaveLength(1);
      expect(logged.filter((m) => m.includes("TASK-S1c") && m.includes("write failed"))).toHaveLength(1);
    });

    it("runs the fix step and logs when reading the task status fails", async () => {
      const logged: string[] = [];
      const { run, eng, fake } = await awaiting("TASK-S1d", { review: { maxFixRounds: 0 } }, undefined, (m) => logged.push(m));
      backlog.taskStatus = TEST_STATUSES.review;
      backlog.statuses.length = 0;
      const getTask = backlog.getTask.bind(backlog);
      let failNext = true;
      backlog.getTask = async (taskId: string) => {
        if (failNext) {
          failNext = false;
          throw new Error("read failed");
        }
        return getTask(taskId);
      };
      await eng.sendBack(run.id, "Rename the helper.", "web");
      failNext = true;
      const finished = await eng.processNext();
      expect(finished).toMatchObject({ state: RUN_STATE.awaitingHuman, round: 2 });
      expect(fake.fixInputs).toHaveLength(1);
      expect(logged.filter((m) => m.includes("TASK-S1d") && m.includes("read failed"))).toHaveLength(1);
      expect(backlog.statuses.map((s) => s.status)).not.toContain(TEST_STATUSES.active);
    });

    it("can be repeated: each send back adds a decision and a round", async () => {
      const { run, eng } = await awaiting("TASK-S2");
      await eng.sendBack(run.id, "first", "web");
      await eng.processNext();
      await eng.sendBack(run.id, "second", "cli");
      await eng.processNext();
      expect(store.getRun(run.id)!.round).toBe(3);
      expect(store.listDecisions(run.id).map((d) => d.comment)).toEqual(["first", "second"]);
    });

    it("refuses an empty comment, an unknown run, a run in another state and a repeat, and changes nothing", async () => {
      const { run, eng } = await awaiting("TASK-S3");
      expect(await codeOf(eng.sendBack(run.id, "   ", "web"))).toBe("empty-comment");
      expect(await codeOf(eng.sendBack(9999, "x", "web"))).toBe("not-found");
      expect(store.listDecisions(run.id)).toEqual([]);
      expect(store.getRun(run.id)!.round).toBe(1);

      await eng.sendBack(run.id, "go", "web");
      // The run is in a fix round now, no longer waiting for review.
      expect(await codeOf(eng.sendBack(run.id, "again", "web"))).toBe("not-sendable");
      expect(store.listDecisions(run.id)).toHaveLength(1);

      const queued = queueUnclaimed("TASK-S3b");
      expect(await codeOf(eng.sendBack(queued.id, "x", "web"))).toBe("not-sendable");
      store.updateRun(queued.id, { state: RUN_STATE.blocked });
      expect(await codeOf(eng.sendBack(queued.id, "x", "web"))).toBe("not-sendable");
      expect(store.listDecisions(queued.id)).toEqual([]);
    });

    it("refuses a run that waits for an answer to an agent question", async () => {
      const run = await askedRun("TASK-S4", "Which one?");
      const eng = engine(new FakeRunner());
      expect(await codeOf(eng.sendBack(run.id, "x", "web"))).toBe("open-question");
      expect(store.listDecisions(run.id)).toEqual([]);
      expect(store.getRun(run.id)!.round).toBe(1);
    });

    it("refuses while the engine is stopping", async () => {
      const { run, eng } = await awaiting("TASK-S5");
      await eng.stop();
      expect(await codeOf(eng.sendBack(run.id, "x", "web"))).toBe("stopping");
      expect(store.listDecisions(run.id)).toEqual([]);
    });

    it("still sends back when the comment write fails", async () => {
      const { run, eng } = await awaiting("TASK-S6");
      backlog.failComment = true;
      await eng.sendBack(run.id, "x", "web");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.fix);
    });

    it("does not use up the automatic fix rounds", async () => {
      const blockingReview = () =>
        okResult({ sessionId: "sess-review", output: { ok: true, value: { review: "## Review\nBroken", blocking: true, summary: "blocks" } } });
      const { run, eng, fake } = await awaiting(
        "TASK-S7",
        { review: { maxFixRounds: 1 } },
        new FakeRunner(implementSession, undefined, blockingReview),
      );
      // One automatic round ran (round 2); a human send back adds a round 3 on top of it.
      expect(store.getRun(run.id)!.round).toBe(2);
      await eng.sendBack(run.id, "also this", "web");
      await eng.processNext();
      expect(store.getRun(run.id)!.round).toBe(3);
      expect(fake.fixInputs).toHaveLength(2);
      expect(fake.fixInputs[1]!.prompt).toContain("also this");
    });
  });

  describe("a run waiting for plan approval", () => {
    const revisedPlans = (planInputs: () => SessionRunInput[]) => () => {
      const version = planInputs().length;
      return planResult({ implementationPlan: `plan version ${version}`, verificationPlan: `verify version ${version}` });
    };

    async function parkedPlan(taskId: string) {
      const run = queueUnclaimed(taskId);
      const runner: FakeRunner = new FakeRunner(implementSession, undefined, undefined, undefined, revisedPlans(() => runner.planInputs));
      const eng = engine(runner, { review: { maxFixRounds: 0 } });
      await eng.processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingPlan);
      backlog.comments.length = 0;
      return { run, eng, runner };
    }

    it("records the comment, reruns the plan step with it and parks in awaiting-plan again without a fix round", async () => {
      const { run, eng, runner } = await parkedPlan("TASK-S10");
      await eng.sendBack(run.id, "Also cover the CLI.", "web");
      expect(store.listDecisions(run.id)).toMatchObject([{ kind: "send_back", comment: "Also cover the CLI." }]);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.plan);
      expect(backlog.comments[0]!.text).toContain("plan: sent back by web; revising to version 2");

      const parked = await eng.processNext();
      expect(parked).toMatchObject({ state: RUN_STATE.awaitingPlan, round: 1 });
      expect(runner.planInputs).toHaveLength(2);
      const prompt = runner.planInputs[1]!.prompt;
      expect(prompt).toContain("Also cover the CLI.");
      expect(prompt).toContain("plan version 1");
      expect(prompt).toContain("verify version 1");
      expect(runner.planInputs[1]!.resumeSessionId).toBeUndefined();
      expect(store.listSteps(run.id).map((s) => [s.role, s.state])).toEqual([
        ["worktree", "done"],
        ["prepare", "done"],
        ["plan", "done"],
        ["plan", "done"],
      ]);
      expect(eng.planVersions(run.id)).toHaveLength(2);
      expect(backlog.statuses).toEqual([]);
      expect(runner.inputs).toHaveLength(0);
      expect(store.listEvents({ projectId: project.id }).filter((e) => e.kind === "run.roundStarted")).toEqual([]);
    });

    it("implements from the latest version once it is approved, and counts a second revision as version 3", async () => {
      const { run, eng, runner } = await parkedPlan("TASK-S11");
      await eng.sendBack(run.id, "one", "web");
      await eng.processNext();
      await eng.sendBack(run.id, "two", "web");
      await eng.processNext();
      expect(runner.planInputs[2]!.prompt).toContain("plan version 2");
      expect(runner.planInputs[2]!.prompt).toContain("read version 2 of your plan");
      expect(eng.planVersions(run.id)).toHaveLength(3);

      await eng.approvePlan(run.id, "web");
      const finished = await eng.processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(runner.inputs[0]!.prompt).toContain("plan version 3");
      expect(backlog.plans[0]!.text).toContain("plan version 3");
      expect(store.listDecisions(run.id).map((d) => d.kind)).toEqual(["send_back", "send_back", "approve-plan"]);
    });

    it("lets the revision ask a question and resumes only the revision's session on the reply", async () => {
      const run = queueUnclaimed("TASK-S12");
      let asked = false;
      const runner: FakeRunner = new FakeRunner(implementSession, undefined, undefined, undefined, async (input) => {
        if (runner.planInputs.length === 2 && !asked) {
          asked = true;
          await askOperator(input, "Which CLI?");
          return okResult({ sessionId: "sess-plan-2" });
        }
        return planResult({ implementationPlan: `plan ${runner.planInputs.length}` });
      });
      const eng = engine(runner);
      await eng.processNext();
      await eng.sendBack(run.id, "revise", "web");
      await eng.processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
      await eng.reply(run.id, "The factory CLI");
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.plan);
      const parked = await eng.processNext();
      expect(parked!.state).toBe(RUN_STATE.awaitingPlan);
      expect(runner.planInputs).toHaveLength(3);
      expect(runner.planInputs[2]!.resumeSessionId).toBe("sess-plan-2");
      expect(runner.planInputs[2]!.prompt).toContain("The factory CLI");
      expect(eng.planVersions(run.id)).toHaveLength(2);
    });

    it("resumes the revision after a restart instead of approving the earlier version", async () => {
      const { run, eng } = await parkedPlan("TASK-S13");
      await eng.sendBack(run.id, "revise", "web");
      let again: RunEngine | undefined;
      const stopping = new FakeRunner(undefined, undefined, undefined, undefined, async () => {
        await again!.stop();
        return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
      });
      again = engine(stopping);
      await again.processNext();
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.plan);
      const plans = store.listSteps(run.id).filter((s) => s.role === "plan");
      expect(plans.map((s) => s.state)).toEqual([STEP_STATE.done, STEP_STATE.interrupted]);

      const resumed = new FakeRunner(undefined, undefined, undefined, undefined, () => planResult({ implementationPlan: "revised" }));
      const parked = await engine(resumed).processNext();
      expect(parked!.state).toBe(RUN_STATE.awaitingPlan);
      expect(resumed.planInputs[0]!.resumeSessionId).toBeDefined();
      expect(resumed.planInputs[0]!.prompt).toBe(INTERRUPTED_NOTE);
    });
  });
});

describe("abort of a run with a live session", () => {
  /** An implement session that waits until the engine fires the run's abort signal. */
  const hangingImplement = () => {
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const behavior = (input: SessionRunInput) =>
      new Promise<SessionResult>((resolve) => {
        started();
        const finish = () => resolve(okResult({ sessionId: "sess-live", exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true }));
        if (input.signal?.aborted) finish();
        input.signal?.addEventListener("abort", finish, { once: true });
      });
    return { behavior, running };
  };

  it("stops the session, ends its step interrupted, marks the run aborted, records the decision and comments", async () => {
    const run = queueApproved("TASK-L1");
    const { behavior, running } = hangingImplement();
    const runner = new FakeRunner(behavior);
    const eng = engine(runner);
    const working = eng.processNext();
    await running;
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.implement);
    const before = Date.now();
    await eng.abortRun(run.id, "web");
    await working;

    expect(runner.inputs[0]!.signal?.aborted).toBe(true);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    const implement = store.listSteps(run.id).filter((s) => s.role === "implement");
    expect(implement.map((s) => s.state)).toEqual([STEP_STATE.interrupted]);
    expect(store.listSteps(run.id).some((s) => s.role === "verify")).toBe(false);
    const decisions = store.listDecisions(run.id);
    expect(decisions).toMatchObject([{ kind: "abort", comment: "aborted by web" }]);
    expect(decisions[0]!.at).toBeGreaterThanOrEqual(before);
    expect(backlog.comments.at(-1)!.text).toBe(`executor: factory\nrun: ${run.id}\naborted by: web\nsession stopped in state: implement`);
    expect(store.getOpenRun(project.id, "TASK-L1")).toBeUndefined();
    // Nothing starts the aborted run again.
    expect(await eng.processNext()).toBeNull();
  });

  it("keeps the run aborted when the scheduler loop runs again after the session ends", async () => {
    const run = queueApproved("TASK-L5");
    const { behavior, running } = hangingImplement();
    const runner = new FakeRunner(behavior);
    const eng = engine(runner);
    eng.start();
    await running;
    await eng.abortRun(run.id, "web");
    await eng.idle();
    await new Promise((r) => setTimeout(r, 100));
    await eng.idle();
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(store.listSteps(run.id).filter((s) => s.role === "implement")).toHaveLength(1);
    expect(runner.inputs).toHaveLength(1);
    await eng.stop();
  });

  it("retries a run with a live session: the session stops and a fresh run is queued", async () => {
    const run = queueApproved("TASK-L2");
    const { behavior, running } = hangingImplement();
    const eng = engine(new FakeRunner(behavior));
    const working = eng.processNext();
    await running;
    const fresh = await eng.retryRun(run.id, "web");
    await working;
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(fresh).toMatchObject({ state: RUN_STATE.queued, taskId: "TASK-L2" });
  });

  it("aborts a run that waits for review", async () => {
    const run = queueApproved("TASK-L3");
    const eng = engine(new FakeRunner());
    await eng.processNext();
    await eng.abortRun(run.id, "cli");
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
  });

  it("aborts anyway when the work does not end within the abort wait, and logs it", async () => {
    const run = queueApproved("TASK-L4");
    const logs: string[] = [];
    let release!: () => void;
    const stuck = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const runner = new FakeRunner(async () => {
      started();
      await stuck;
      return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true });
    });
    const eng = engine(runner, {}, undefined, (m) => logs.push(m), { abortWaitMs: 20 });
    const working = eng.processNext();
    await running;
    await eng.abortRun(run.id, "web");
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(logs.join("\n")).toContain("did not stop within the abort wait");
    release();
    await working;
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
  });
});

describe("decisions carry their time", () => {
  it("stamps approve, send back, plan approval and abort, so the wait for the human can be measured", async () => {
    const run = queueUnclaimed("TASK-D1");
    const eng = engine(new FakeRunner(), { review: { maxFixRounds: 0 } });
    await eng.processNext();
    const parkedAt = store.getRun(run.id)!.updatedAt ?? 0;
    await new Promise((r) => setTimeout(r, 5));
    await eng.sendBack(run.id, "revise", "web");
    await eng.processNext();
    await eng.approvePlan(run.id, "web");
    await eng.processNext();
    await eng.sendBack(run.id, "fix it", "web");
    await eng.processNext();
    await eng.approveRun(run.id, "web");
    const decisions = store.listDecisions(run.id);
    expect(decisions.map((d) => d.kind)).toEqual(["send_back", "approve-plan", "send_back", "approve"]);
    for (const d of decisions) expect(d.at).toBeGreaterThan(0);
    for (let i = 1; i < decisions.length; i++) expect(decisions[i]!.at).toBeGreaterThanOrEqual(decisions[i - 1]!.at);
    expect(decisions[0]!.at).toBeGreaterThanOrEqual(parkedAt);
    await eng.stop();
  });
});

describe("statements", () => {
  const verifyValue = (criteria: Record<string, unknown>[] = [], extra: Record<string, unknown> = {}) => ({
    writeUp: "verified",
    driveGuidance: { found: true, source: "CLAUDE.md" },
    walkthrough: [],
    decisions: [],
    checks: [],
    criteria,
    ...extra,
  });
  const verifyWith = (value: unknown) => () => okResult({ sessionId: "sess-verify", output: { ok: true, value } });
  const criterion = (kind: string, number: number, status: string, method: string, extra: Record<string, unknown> = {}) => ({
    kind,
    number,
    status,
    method,
    proof: method === "none" ? "" : "quoted",
    artifacts: [],
    note: "noted",
    ...extra,
  });
  const reviewWith = (problems: unknown[], decisions: unknown[] = []) => () =>
    okResult({ sessionId: "sess-review", output: { ok: true, value: { review: "## Review", blocking: false, summary: "ok", problems, decisions } } });
  const reviewProblem = {
    title: "The reader drops a case",
    severity: "yellow",
    group: "wrong or missing",
    requirements: ["AC 1: it works"],
    expected: "all cases",
    actual: "one case",
    comments: "",
    proposedFix: "handle it",
  };
  const stepOf = (runId: number, role: string) => store.listSteps(runId).filter((s) => s.role === role);
  const rowsOf = (runId: number) => store.listStatements(runId);

  it("writes the shoulds before verify, then rows tied to the verify, review and evidence steps", async () => {
    const run = queue("TASK-ST1");
    const runner = new FakeRunner(
      undefined,
      verifyWith(
        verifyValue([criterion("ac", 1, "pass", "none"), criterion("dod", 1, "pass", "test")], {
          decisions: [{ severity: "green", text: "Kept the old format", requirement: "AC 1: it works" }],
        }),
      ),
      reviewWith([reviewProblem], [{ text: "A new default", severity: "yellow", requirement: "not asked for", context: "Because." }]),
    );
    await engine(runner).processNext();

    const rows = rowsOf(run.id);
    const shoulds = rows.filter((r) => r.kind === "should");
    expect(shoulds.map((s) => [s.title, s.stepId, s.author])).toEqual([
      ["It works", null, "factory"],
      ["Docs updated", null, "factory"],
      ["The change merges cleanly with the target branch", null, "factory"],
      ["The test command passes", null, "factory"],
      ["The repo documents how to drive the app", null, "factory"],
      ["The change follows the repo's standing rules (CLAUDE.md, AGENTS.md)", null, "factory"],
    ]);
    expect(shoulds[0]).toMatchObject({ ref: "s1", data: { source: "ac", number: 1 } });
    const verify = stepOf(run.id, "verify")[0]!;
    const review = stepOf(run.id, "review")[0]!;
    const evidence = stepOf(run.id, "evidence")[0]!;
    const verifyRowsOf = rows.filter((r) => r.stepId === verify.id);
    expect(verifyRowsOf.map((r) => r.kind)).toEqual(["verdict", "verdict", "verdict", "choice"]);
    expect(Math.min(...verifyRowsOf.map((r) => r.id))).toBeGreaterThan(Math.max(...shoulds.map((r) => r.id)));
    expect(verifyRowsOf[0]).toMatchObject({ title: "AC 1: pass", replyTo: ["s1"], status: "pass", author: `verify:${verify.model}`, round: 1 });
    expect(verifyRowsOf[3]).toMatchObject({ about: [{ type: "statement", ref: "s1" }] });
    expect(rows.filter((r) => r.stepId === review.id).map((r) => [r.kind, r.next])).toEqual([["problem", "fix"], ["choice", null]]);
    // Both passes cite no file or diff hunk, so factory rejects the proof: a weak-pass problem addressed to verify and a failing verdict on each should.
    const factory = rows.filter((r) => r.stepId === evidence.id);
    expect(factory.map((r) => [r.kind, r.title, r.next, r.status, r.author, r.replyTo])).toEqual([
      ["problem", "AC 1 is only weakly shown", "verify", null, "factory", []],
      ["problem", "DoD 1 is only weakly shown", "verify", null, "factory", []],
      ["verdict", "AC 1: fail, the proof was rejected", null, "fail", "factory", ["s1"]],
      ["verdict", "DoD 1: fail, the proof was rejected", null, "fail", "factory", ["s2"]],
    ]);
    expect(new Set(rows.map((r) => r.ref)).size).toBe(rows.length);
    // What agents, the page and Approve read stays as it was.
    expect(judgedOf(run.id).map((r) => [r.kind, r.number, r.result])).toEqual([["ac", 1, "fail"], ["dod", 1, "fail"]]);
    // A run with statement rows writes no evidence_results rows.
    expect(store.listEvidenceResults(run.id)).toEqual([]);
  });

  it("lists only the latest finished attempt of a verify step that was run again", async () => {
    const run = queue("TASK-ST2");
    await engine(new FakeRunner(undefined, verifyWith(verifyValue([criterion("ac", 1, "pass", "test")])))).processNext();
    const first = stepOf(run.id, "verify")[0]!;
    store.updateStep(first.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.verify });
    const evidence = stepOf(run.id, "evidence")[0]!;
    store.updateStep(evidence.id, { state: STEP_STATE.interrupted });
    // A restart alone republishes the accepted submission. An explicit resume starts a new attempt.
    store.addResume({ runId: run.id, role: "verify", round: 1, actor: "cli", lastStepId: evidence.id,
      turns: null, minutes: null, budgetUsd: null });
    await engine(new FakeRunner(undefined, verifyWith(verifyValue([criterion("ac", 1, "fail", "test")])))).processNext();

    const second = stepOf(run.id, "verify").at(-1)!;
    expect(second.id).not.toBe(first.id);
    const verdicts = rowsOf(run.id).filter((r) => r.kind === "verdict" && r.title.startsWith("AC 1") && r.author.startsWith("verify"));
    expect(verdicts.map((r) => [r.stepId, r.status])).toEqual([[second.id, "fail"]]);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM statements WHERE step_id = ?").get(first.id)).toEqual({ n: 2 });
    expect(rowsOf(run.id).filter((r) => r.kind === "should")).toHaveLength(6);
  });

  it("writes nothing a second time when factoryd restarts after verify and review finished", async () => {
    const run = queue("TASK-ST3");
    await engine(new FakeRunner(undefined, verifyWith(verifyValue([criterion("ac", 1, "pass", "test")])), reviewWith([reviewProblem]))).processNext();
    const before = store.listStatements(run.id).map((r) => [r.id, r.ref, r.stepId]);
    const evidence = stepOf(run.id, "evidence")[0]!;
    store.updateStep(evidence.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    const second = new FakeRunner();
    await engine(second).processNext();

    expect(second.verifyInputs).toHaveLength(0);
    expect(second.reviewInputs).toHaveLength(0);
    const after = store.listStatements(run.id).map((r) => [r.id, r.ref, r.stepId]);
    // The new evidence attempt supersedes the interrupted one; every earlier row keeps its id and ref.
    expect(after.filter(([id]) => (before.map((b) => b[0]) as unknown[]).includes(id))).toEqual(before.filter(([, , stepId]) => stepId !== evidence.id));
    expect(after.filter(([, , stepId]) => stepId === stepOf(run.id, "verify")[0]!.id)).toHaveLength(before.filter(([, , stepId]) => stepId === stepOf(run.id, "verify")[0]!.id).length);
  });

  it("renders evidence.md from the rows, with each problem, decision and coverage row showing its id", async () => {
    const run = queue("TASK-ST5");
    await engine(new FakeRunner(undefined, verifyWith(verifyValue([criterion("ac", 1, "pass", "none"), criterion("dod", 1, "pass", "test")])), reviewWith([reviewProblem], [{ text: "A new default", severity: "yellow", requirement: "not asked for", context: "Because." }]))).processNext();
    const md = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
    const refs = new Set(rowsOf(run.id).map((r) => r.ref));
    const problemLines = md.split("\n").filter((l) => /^(🔴|🟡|🟢) \*\*/u.test(l));
    expect(problemLines.length).toBeGreaterThan(0);
    for (const line of problemLines) expect(line).toMatch(/\*\* (`s\d+` ?)+ · /);
    expect(md).toMatch(/- (🔴|🟡|🟢) \*\*A new default\*\* `s\d+`/u);
    expect(md).toMatch(/\| AC 1: It works `s1` \|/);
    for (const id of md.matchAll(/`(s\d+)`/g)) expect(refs.has(id[1]!)).toBe(true);
    expect(store.listEvidenceResults(run.id)).toEqual([]);
  });

  it("writes evidence.md again after a restart when the evidence step finished but the file is missing", async () => {
    const run = queue("TASK-ST6");
    await engine(new FakeRunner(undefined, verifyWith(verifyValue([criterion("ac", 1, "pass", "none")])))).processNext();
    const file = join(evidenceOutputDir(home, run.id), "evidence.md");
    const before = await readFile(file, "utf8");
    await rm(file);
    store.updateRun(run.id, { state: RUN_STATE.evidence });
    await engine(new FakeRunner()).processNext();
    expect(await readFile(file, "utf8")).toBe(before);
    expect(stepOf(run.id, "evidence").filter((s) => s.state === STEP_STATE.done)).toHaveLength(1);
  });

  it("writes the results and renders the page from the reports for a run with no should rows", async () => {
    const run = queue("TASK-ST7");
    vi.spyOn(store, "hasShoulds").mockReturnValue(false);
    await engine(new FakeRunner(undefined, verifyWith(verifyValue([criterion("ac", 1, "pass", "none"), criterion("dod", 1, "pass", "test")])))).processNext();
    expect(store.listEvidenceResults(run.id).map((r) => [r.kind, r.number, r.result])).toEqual([["ac", 1, "fail"], ["dod", 1, "fail"]]);
    const md = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
    expect(md).not.toMatch(/`s\d+`/);
    expect(md).toContain("AC 1 is only weakly shown");
  });

  it("writes no verify rows when the verify step ends blocked", async () => {
    const run = queue("TASK-ST4");
    const finished = await engine(
      new FakeRunner(undefined, async (input) => {
        await writeFile(join(input.cwd, "planted.txt"), "x\n");
        return verifyWith(verifyValue([criterion("ac", 1, "pass", "test")]))();
      }),
    ).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(stepOf(run.id, "verify")[0]!.state).toBe(STEP_STATE.failed);
    expect(rowsOf(run.id).map((r) => r.kind)).toEqual(Array(6).fill("should"));
  });
});

describe("open problems and choices in later rounds", () => {
  const verifyWith = (status: string) => () =>
    okResult({
      sessionId: "sess-verify",
      output: {
        ok: true,
        value: {
          writeUp: "verified",
          driveGuidance: { found: true, source: "CLAUDE.md" },
          walkthrough: [],
          decisions: [],
          checks: [],
          criteria: [{ kind: "ac", number: 1, status, method: status === "pass" ? "none" : "test", proof: "quoted", artifacts: [], note: "noted" }],
        },
      },
    });
  const reviewProblem = {
    title: "The reader drops a case",
    severity: "red",
    group: "wrong or missing",
    next: "fix",
    requirements: ["AC 1: it works"],
    expected: "all cases",
    actual: "one case",
    comments: "",
    proposedFix: "handle it",
  };
  const reviewChoice = { text: "Detects a newer build by file mtime", severity: "yellow", requirement: "not asked for", context: "Because." };
  const reviewValue = (extra: Record<string, unknown>) => ({ review: "## Review", summary: "ok", problems: [], decisions: [], ...extra });
  const logged: string[] = [];

  /** A runner whose reviews are chosen by call number from the refs of the problem and choice round 1 raised. */
  function scenario(verdictsByCall: Record<number, (problem: string, choice: string) => unknown[]>, extraByCall: Record<number, (problem: string, choice: string) => Record<string, unknown>> = {}) {
    let call = 0;
    const raised = { problem: "", choice: "" };
    const review = () => {
      call += 1;
      if (call === 1) return okResult({ sessionId: "sess-review", output: { ok: true, value: reviewValue({ problems: [reviewProblem], decisions: [reviewChoice] }) } });
      const rows = store.listStatements(run!.id);
      raised.problem = rows.find((r) => r.kind === "problem" && r.author.startsWith("review"))!.ref;
      raised.choice = rows.find((r) => r.kind === "choice" && r.author.startsWith("review"))!.ref;
      return okResult({ sessionId: "sess-review", output: { ok: true, value: reviewValue({ threadVerdicts: verdictsByCall[call]?.(raised.problem, raised.choice) ?? [], ...(extraByCall[call]?.(raised.problem, raised.choice) ?? {}) }) } });
    };
    let run: ReturnType<typeof queue> | undefined;
    return {
      start: (taskId: string, verify = verifyWith("pass")) => {
        run = queue(taskId);
        const runner = new FakeRunner(() => okResult({ sessionId: "sess-impl" }), verify, review);
        return { run, runner, eng: engine(runner, { review: { maxFixRounds: 0 } }, undefined, (m) => logged.push(m)) };
      },
    };
  }
  const rowsOf = (runId: number, round?: number) => store.listStatements(runId, round === undefined ? {} : { round });

  it("stores a review's replacement, drops one refused replacement with a logged reason, and lists only the replacement in the next round's prompt", async () => {
    const REWORDED = "The reader drops two cases";
    const sc = scenario(
      {},
      {
        2: (p) => ({
          problems: [
            { ...reviewProblem, title: REWORDED, severity: "yellow", replaces: [p] },
            { ...reviewProblem, title: "A replacement of an unlisted statement", replaces: ["s1"] },
            { ...reviewProblem, title: "A plain new problem" },
          ],
        }),
      },
    );
    const { run, runner, eng } = sc.start("TASK-RP1");
    await eng.processNext();
    const original = rowsOf(run.id).find((r) => r.kind === "problem" && r.author.startsWith("review"))!;
    await eng.sendBack(run.id, "Look again.", "web");
    await eng.processNext();

    const round2 = rowsOf(run.id, 2).filter((r) => r.kind === "problem" && r.author.startsWith("review"));
    expect(round2.map((r) => r.title)).toEqual([REWORDED, "A plain new problem"]);
    expect(round2[0]!.replaces).toEqual([original.ref]);
    expect(logged.join("\n")).toMatch(/review: statement 'A replacement of an unlisted statement' not stored: s1 was not listed for this step/);
    expect(logged.join("\n")).not.toMatch(new RegExp(`the review of run \\d+ gave no verdict for [^\\n]*${original.ref}\\b`));

    await eng.sendBack(run.id, "Once more.", "web");
    await eng.processNext();
    const prompt = runner.reviewInputs[2]!.prompt;
    expect(prompt).toContain(REWORDED);
    expect(prompt).toContain("A plain new problem");
    expect(prompt).not.toContain(`\`${original.ref}\``);
  });

  it("leaves a listed choice open and logs that the review gave it no verdict when its replacement of another role's choice is refused", async () => {
    let runId = 0;
    const verifyChoice = () => {
      const result = verifyWith("pass")() as ReturnType<typeof okResult>;
      (result as { output: { value: { decisions: unknown[] } } }).output.value.decisions = [{ severity: "yellow", text: "Verify's own choice", requirement: "AC 1" }];
      return result;
    };
    const sc = scenario(
      {},
      {
        2: () => {
          const ref = rowsOf(runId).find((r) => r.kind === "choice" && r.author.startsWith("verify"))!.ref;
          return { decisions: [{ ...reviewChoice, text: "Review's take on it", replaces: [ref] }] };
        },
      },
    );
    const { run, eng } = sc.start("TASK-RP2", verifyChoice as never);
    runId = run.id;
    await eng.processNext();
    const theirs = rowsOf(run.id).find((r) => r.kind === "choice" && r.author.startsWith("verify"))!;
    await eng.sendBack(run.id, "Again.", "web");
    await eng.processNext();

    expect(rowsOf(run.id, 2).some((r) => r.title === "Review's take on it")).toBe(false);
    const log = logged.join("\n");
    expect(log).toContain("statement 'Review's take on it' not stored");
    expect(log).toMatch(new RegExp(`gave no verdict for [^\\n]*${theirs.ref}\\b`));
  });

  it("gives the fix, verify and review prompts of round 2 the open problem, the choice and the operator's comment, then closes them by verdict", async () => {
    const sc = scenario({
      2: (p, c) => [
        { id: p, status: "not addressed", note: "still dropped" },
        { id: c, status: "confirmed", note: "stands" },
        { id: "s9999", status: "confirmed", note: "made up" },
      ],
      3: (p) => [{ id: p, status: "confirmed", note: "fixed now" }],
    });
    const { run, runner, eng } = sc.start("TASK-TH1");
    await eng.processNext();
    const problem = rowsOf(run.id).find((r) => r.kind === "problem" && r.author.startsWith("review"))!;
    const choice = rowsOf(run.id).find((r) => r.kind === "choice" && r.author.startsWith("review"))!;
    // Round 1 prompts list nothing.
    expect(runner.reviewInputs[0]!.prompt).not.toContain("Open problems and choices");
    expect(runner.verifyInputs[0]!.prompt).not.toContain("Open problems and choices");

    await eng.sendBack(run.id, "Rename the helper.", "web");
    const note = rowsOf(run.id, 2).find((r) => r.author === "operator")!;
    expect(note).toMatchObject({ kind: "note", stepId: null, round: 2, title: "Operator send-back, round 2", body: "Rename the helper." });
    await eng.processNext();

    const fix = runner.fixInputs[0]!.prompt;
    // The problem addressed to fix is the round's input, in full; the choice is listed as context.
    expect(fix).toContain(`### Statements to address\n#### \`${problem.ref}\` (problem, round 1, red, next: fix) The reader drops a case`);
    expect(fix).not.toContain("## Open problems to fix");
    expect(fix).toContain(`## Also open\n- \`${choice.ref}\``);
    expect(fix.split("Rename the helper.")).toHaveLength(2);
    for (const prompt of [runner.verifyInputs[1]!.prompt, runner.reviewInputs[1]!.prompt]) {
      expect(prompt).toContain(`\`${problem.ref}\` (problem, round 1, red, next: fix) The reader drops a case`);
      expect(prompt).toContain(`\`${choice.ref}\``);
      expect(prompt).toContain("Rename the helper.");
    }
    expect(runner.reviewInputs[1]!.prompt).toContain("`threadVerdicts`");
    expect(runner.reviewInputs[1]!.prompt).not.toContain("Previous review");

    // The review's verdicts become rows by id; the unlisted id is logged and dropped.
    const verdicts = rowsOf(run.id, 2).filter((r) => r.kind === "verdict" && r.author.startsWith("review"));
    expect(verdicts.map((r) => [r.replyTo, r.status])).toEqual([[[problem.ref], "not addressed"], [[choice.ref], "confirmed"]]);
    expect(logged.join("\n")).toContain("s9999");

    // The problem is still open on round 2's page, once, with its round; the confirmed choice is gone.
    const page = await readFile(join(evidenceOutputDir(home, run.id), "evidence.md"), "utf8");
    expect(page.split("**The reader drops a case**").length - 1).toBe(1);
    expect(page).toContain(`**The reader drops a case** \`${problem.ref}\` (raised in round 1)`);
    expect(page).not.toContain("Detects a newer build");
    expect(page).toMatch(/\| 🔴 The reader drops a case/u);

    // Round 3: the problem is still listed, the confirmed choice is not.
    await eng.sendBack(run.id, "Also this.", "web");
    await eng.processNext();
    for (const prompt of [runner.fixInputs[1]!.prompt, runner.verifyInputs[2]!.prompt, runner.reviewInputs[2]!.prompt]) {
      expect(prompt).toContain(`\`${problem.ref}\``);
      expect(prompt).not.toContain(`\`${choice.ref}\``);
      expect(prompt).toContain("Rename the helper.");
    }
    // Round 3 confirms it, so nothing is open at Approve.
    expect(openThreads(rowsOf(run.id)).filter((r) => r.author.startsWith("review"))).toEqual([]);
    await eng.stop();
  });

  it("does not write factory's own problem again while it applies, and closes it when a round no longer produces it", async () => {
    const sc = scenario({});
    const { run, eng } = sc.start("TASK-TH2");
    await eng.processNext();
    const weak = () => rowsOf(run.id).filter((r) => r.kind === "problem" && r.title === "AC 1 is only weakly shown");
    expect(weak()).toHaveLength(1);
    await eng.sendBack(run.id, "again", "web");
    await eng.processNext();
    expect(weak()).toHaveLength(1);
    expect(weak()[0]!.round).toBe(1);
    expect(openThreads(rowsOf(run.id), { raisedBefore: 3, throughRound: 2 }).map((r) => r.title)).toContain("AC 1 is only weakly shown");
    await eng.stop();
  });

  it("closes factory's own problem with a factory confirmed verdict when the next round's verify no longer produces it", async () => {
    let verifyCalls = 0;
    const sc = scenario({});
    const { run, eng } = sc.start("TASK-TH3", () => verifyWith(++verifyCalls === 1 ? "pass" : "fail")());
    await eng.processNext();
    const weak = rowsOf(run.id).find((r) => r.title === "AC 1 is only weakly shown")!;
    await eng.sendBack(run.id, "again", "web");
    await eng.processNext();
    const closing = rowsOf(run.id).filter((r) => r.kind === "verdict" && r.replyTo.includes(weak.ref));
    expect(closing).toMatchObject([{ author: "factory", status: "confirmed", round: 2 }]);
    expect(openThreads(rowsOf(run.id)).map((r) => r.ref)).not.toContain(weak.ref);
    await eng.stop();
  });

  it("closes what is open when the operator approves, and records that it was open", async () => {
    const sc = scenario({});
    const { run, eng } = sc.start("TASK-TH4");
    await eng.processNext();
    const open = openThreads(rowsOf(run.id));
    expect(open.length).toBeGreaterThanOrEqual(2);
    await eng.approveRun(run.id, "web");
    const approved = rowsOf(run.id).filter((r) => r.author === "operator" && r.kind === "verdict");
    expect(approved.map((r) => [r.replyTo[0], r.status, r.title]).sort()).toEqual(open.map((t) => [t.ref, "approved while open", "Approved with this still open"]).sort());
    expect(approved.every((r) => r.round === 1 && r.stepId === null)).toBe(true);
    expect(openThreads(rowsOf(run.id))).toEqual([]);
    await eng.stop();
  });

  it("stores no operator statement for a plan send-back", async () => {
    const run = queueUnclaimed("TASK-TH5");
    const eng = engine(new FakeRunner(), { review: { maxFixRounds: 0 } });
    await eng.processNext();
    await eng.sendBack(run.id, "revise the plan", "web");
    expect(rowsOf(run.id).filter((r) => r.author === "operator")).toEqual([]);
    await eng.stop();
  });
});

describe("open threads: review audience, own problems and automatic rounds", () => {
  const verifyOf = (extra: (call: number) => Record<string, unknown>) => {
    let call = 0;
    return () => {
      call += 1;
      return okResult({
        sessionId: "sess-verify",
        output: {
          ok: true,
          value: { writeUp: "v", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], checks: [], criteria: [{ kind: "ac", number: 1, status: "pass", method: "none", proof: "q", artifacts: [], note: "n", ...extra(call) }] },
        },
      });
    };
  };
  const reviewOf = (value: (call: number, runId: number) => Record<string, unknown>) => {
    let call = 0;
    let runId = 0;
    return { setRun: (id: number) => (runId = id), fn: () => okResult({ sessionId: "sess-review", output: { ok: true, value: { review: "## Review", summary: "ok", problems: [], decisions: [], ...value(++call, runId) } } }) };
  };
  const rowsOf = (runId: number) => store.listStatements(runId);

  it("asks the review about no problem factory or verify writes, and logs a listed id the review left unanswered", async () => {
    const logs: string[] = [];
    const review = reviewOf((call) =>
      call === 1
        ? {
            problems: [{ title: "The reader drops a case", severity: "red", group: "wrong or missing", requirements: [], expected: "", actual: "one", comments: "", proposedFix: "fix" }],
            decisions: [{ text: "A choice", severity: "yellow", requirement: "not asked for", context: "c" }],
          }
        : { threadVerdicts: [] },
    );
    const run = queue("TASK-TH6");
    const runner = new FakeRunner(undefined, verifyOf(() => ({ checkAfterMerge: "check after release" })), review.fn);
    const eng = engine(runner, { review: { maxFixRounds: 0 } }, undefined, (m) => logs.push(m));
    await eng.processNext();
    await eng.sendBack(run.id, "again", "web");
    await eng.processNext();

    const own = rowsOf(run.id).filter((r) => r.kind === "problem" && !r.author.startsWith("review"));
    expect(own.length).toBeGreaterThan(0);
    const prompt = runner.reviewInputs[1]!.prompt;
    for (const r of own) expect(prompt).not.toContain(`\`${r.ref}\``);
    const reviewRows = rowsOf(run.id).filter((r) => r.author.startsWith("review") && (r.kind === "problem" || r.kind === "choice"));
    for (const r of reviewRows) expect(prompt).toContain(`\`${r.ref}\``);
    for (const r of reviewRows) expect(logs.join("\n")).toMatch(new RegExp(`gave no verdict for [^\\n]*${r.ref}\\b`));
    await eng.stop();
  });

  it("writes verify's check-after-merge problem once while it applies and closes it when a round no longer reports it", async () => {
    const run = queue("TASK-TH7");
    const runner = new FakeRunner(undefined, verifyOf((call) => (call < 3 ? { checkAfterMerge: "check after release" } : {})));
    const eng = engine(runner, { review: { maxFixRounds: 0 } });
    await eng.processNext();
    const later = () => rowsOf(run.id).filter((r) => r.kind === "problem" && r.author.startsWith("verify") && r.next === "later");
    expect(later()).toHaveLength(1);
    await eng.sendBack(run.id, "again", "web");
    await eng.processNext();
    expect(later()).toHaveLength(1);
    expect(openThreads(rowsOf(run.id)).map((r) => r.ref)).toContain(later()[0]!.ref);
    await eng.sendBack(run.id, "once more", "web");
    await eng.processNext();
    const closing = rowsOf(run.id).filter((r) => r.kind === "verdict" && r.replyTo.includes(later()[0]!.ref));
    expect(closing).toMatchObject([{ author: "factory", status: "confirmed", round: 3 }]);
    expect(openThreads(rowsOf(run.id)).map((r) => r.ref)).not.toContain(later()[0]!.ref);
    await eng.stop();
  });

  it("lists a problem of the previous review once in an automatic fix round, as the round's statement and not again as an open thread", async () => {
    const review = reviewOf((call) =>
      call === 1
        ? {
            review: "## Review\nThe markdown is not pasted into the fix prompt.",
            problems: [{ title: "THE-NEW-PROBLEM-TEXT", severity: "red", group: "wrong or missing", next: "fix", requirements: [], expected: "", actual: "one", comments: "", proposedFix: "fix" }],
          }
        : {},
    );
    queue("TASK-TH8");
    const runner = new FakeRunner(undefined, undefined, review.fn);
    const eng = engine(runner, { review: { maxFixRounds: 1 } });
    await eng.processNext();
    expect(runner.fixInputs).toHaveLength(1);
    const prompt = runner.fixInputs[0]!.prompt;
    expect(prompt.split("THE-NEW-PROBLEM-TEXT").length - 1).toBe(1); // only the statement the round lists, nothing from a thread list
    expect(prompt).toContain("#### `s");
    expect(prompt).not.toContain("## Open problems to fix");
    expect(prompt).not.toContain("## Also open");
    expect(prompt).not.toContain("is not pasted into the fix prompt");
    await eng.stop();
  });
});
