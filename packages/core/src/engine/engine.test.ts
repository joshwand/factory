import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mergeRunPlan, runPlanEndMarker, runPlanHeading } from "../backlog/plan.js";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import type { SessionResult, SessionRunInput, SessionRunner } from "../runner/types.js";
import { Store, type Project, type Run } from "../store/index.js";
import { gitIn, makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import {
  INTERRUPTED_NOTE,
  MAX_STEP_ATTEMPTS,
  OPERATOR_QUESTION_RECORDED_TEXT,
  OPERATOR_QUESTION_SERVER,
  OPERATOR_QUESTION_TOOL,
  RUN_STATE,
  STEP_STATE,
} from "./constants.js";
import { ReplyError, RunEngine, type EngineBacklog } from "./engine.js";
import { replyableQuestions } from "./open-questions.js";
import { createQuestionCollector } from "./operator-question.js";
import { ASK_OPERATOR_INSTRUCTION } from "./prompt.js";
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

class FakeRunner implements SessionRunner {
  inputs: SessionRunInput[] = [];
  active = 0;
  maxActive = 0;
  constructor(private behavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = () => okResult()) {}
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    this.inputs.push(input as SessionRunInput);
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      await new Promise((r) => setTimeout(r, 1));
      const result = await this.behavior(input as SessionRunInput);
      if (result.sessionId) store.recordSessionMetrics(input.stepId, { sessionId: result.sessionId });
      return result as SessionResult<T>;
    } finally {
      this.active--;
    }
  }
}

class FakeBacklog implements EngineBacklog {
  statuses: Array<{ taskId: string; status: string }> = [];
  comments: Array<{ taskId: string; text: string; author: string }> = [];
  failComment = false;
  notes: Array<{ taskId: string; text: string }> = [];
  acceptanceCriteria = [{ index: 1, text: "It works", checked: false }];
  definitionOfDone = [{ index: 1, text: "Docs updated", checked: false }];
  references = ["docs/design.md"];
  implementationPlan: string | null = null;
  plans: Array<{ taskId: string; text: string }> = [];
  async mergePlan(taskId: string, runId: number, text: string) {
    this.plans.push({ taskId, text: mergeRunPlan(this.implementationPlan, runId, text) });
    return { status: "applied" } as const;
  }
  async appendNotes(taskId: string, text: string) {
    this.notes.push({ taskId, text });
    return { status: "applied" } as const;
  }
  async getTask(taskId: string) {
    return {
      id: taskId,
      title: `Title ${taskId}`,
      status: TEST_STATUSES.active,
      assignees: [],
      labels: [],
      dependencies: [],
      description: "Do the thing",
      comments: [],
      acceptanceCriteria: this.acceptanceCriteria,
      definitionOfDone: this.definitionOfDone,
      references: this.references,
      implementationPlan: this.implementationPlan,
    } as never;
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
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: repo, slug: "proj" });
  backlog = new FakeBacklog();
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
  await rm(repo, { recursive: true, force: true });
});

function engine(runner: SessionRunner, config: Record<string, unknown> = {}, setupTimeoutMs?: number, log?: (message: string) => void) {
  return new RunEngine({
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

const queue = (taskId: string) =>
  store.createRun({ projectId: project.id, taskId, state: RUN_STATE.queued, factoryVersion: VERSION });

describe("RunEngine", () => {
  it("moves a queued run through claimed, worktree and implement to awaiting-human", async () => {
    const run = queue("TASK-1");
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
      ["claim", "done"],
      ["worktree", "done"],
      ["prepare", "done"],
      ["implement", "done"],
      ["evidence", "done"],
    ]);
    const transitions = store
      .listEvents({ projectId: project.id })
      .reverse()
      .filter((e) => e.kind === "run.stateChanged")
      .map((e) => (e.payload as { to: string }).to);
    expect(transitions).toEqual(["claimed", "worktree", "prepare", "implement", "evidence", "awaiting-human"]);

    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active, TEST_STATUSES.review]);
    expect(backlog.comments).toHaveLength(1);
    expect(backlog.comments[0]!.text).toBe(`executor: factory ${VERSION}\nrun: ${run.id}\nstarting: worktree`);
    // The ready status is the trigger; factory must never write it.
    expect(backlog.statuses.some((s) => s.status === TEST_STATUSES.ready)).toBe(false);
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

    it("asks for a verification plan before coding and for the checks' output in the run's evidence folder", async () => {
      queue("TASK-34");
      const runner = new FakeRunner();
      const finished = await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      expect(prompt).toContain("Before you write any code, write a verification plan");
      expect(prompt).toContain("how each acceptance criterion and each definition of done item will be shown");
      expect(prompt).toContain("the edge cases you expect");
      expect(prompt).toContain("nearby features to re-check");
      expect(prompt).toContain("the evidence each check should produce");
      expect(prompt).toContain("material product, architecture or workflow decision, call the `ask_operator` tool");
      const evidenceDir = join(home, "runs", String(finished!.id), "evidence");
      expect(prompt).toContain(`in the evidence folder: ${evidenceDir}`);
      expect((await stat(evidenceDir)).isDirectory()).toBe(true);
      expect(prompt).toContain("`verificationPlan`");
      expect(prompt).toContain("`evidence`");
    });

    it("tells the agent to save the plan before coding, never rewrite it, and put the draft plan in a question", async () => {
      queue("TASK-34B");
      const runner = new FakeRunner();
      await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      expect(prompt).toContain("Save it as verification-plan.md in the evidence folder");
      expect(prompt).toContain("before you edit any file in the worktree");
      expect(prompt).toContain("Do not rewrite or edit that saved file afterwards");
      expect(prompt).toContain("Put the draft plan, or the part of it the decision affects, in the question text");
      expect(prompt).not.toContain("## Existing implementation plan");
    });

    it("shows an existing plan under its own heading and keeps its text when the run's plan is recorded", async () => {
      backlog.implementationPlan = "1. Operator step: check the CLI";
      queue("TASK-34C");
      const runner = new FakeRunner(() =>
        okResult({
          output: { ok: true, value: { changed: "c", verified: "v", left: "", verificationPlan: "- Run tests", evidence: "" } },
        }),
      );
      const finished = await engine(runner).processNext();
      const prompt = runner.inputs[0]!.prompt;
      expect(prompt).toContain("## Existing implementation plan\n1. Operator step: check the CLI");
      expect(prompt).toContain("Build your verification plan on it");
      expect(prompt).toContain("do not restate the existing plan");
      expect(backlog.plans).toEqual([
        {
          taskId: "TASK-34C",
          text: `1. Operator step: check the CLI\n\n${runPlanHeading(finished!.id)}\n\n- Run tests\n\n${runPlanEndMarker(finished!.id)}`,
        },
      ]);
    });

    it("records a plan whose text is a substring of the existing plan", async () => {
      backlog.implementationPlan = "intro\n\n- Run tests";
      queue("TASK-34D");
      const runner = new FakeRunner(() =>
        okResult({
          output: { ok: true, value: { changed: "c", verified: "v", left: "", verificationPlan: "- Run tests", evidence: "" } },
        }),
      );
      const finished = await engine(runner).processNext();
      expect(backlog.plans).toEqual([
        { taskId: "TASK-34D", text: `intro\n\n- Run tests\n\n${runPlanHeading(finished!.id)}\n\n- Run tests\n\n${runPlanEndMarker(finished!.id)}` },
      ]);
    });

    describe("plan file check", () => {
      const planFileBehavior = (setup: (cwd: string, planFile: string) => Promise<void>) => (input: SessionRunInput) => {
        const evidenceDir = /in the evidence folder: (\S+)/.exec(input.prompt)![1]!;
        return setup(input.cwd, join(evidenceDir, "verification-plan.md")).then(() => okResult());
      };
      const planLine = () => backlog.notes[0]!.text.split("\n").find((l) => l.startsWith("Plan file:"));
      const commit = (cwd: string) => gitIn(cwd, "commit", "-q", "--allow-empty", "-m", "work");
      const SECONDS_OFFSET = 100;
      const shifted = (seconds: number) => new Date(Date.now() + seconds * 1000);

      it("notes a missing plan file", async () => {
        queue("TASK-34E");
        await engine(new FakeRunner()).processNext();
        expect(planLine()).toBe("Plan file: missing");
      });

      it("notes a plan file saved before the first commit", async () => {
        queue("TASK-34F");
        const runner = new FakeRunner(
          planFileBehavior(async (cwd, file) => {
            await writeFile(file, "plan");
            await utimes(file, shifted(-SECONDS_OFFSET), shifted(-SECONDS_OFFSET));
            await commit(cwd);
          }),
        );
        await engine(runner).processNext();
        expect(planLine()).toBe("Plan file: saved before the first commit");
      });

      it("notes a plan file written after the first commit with both times", async () => {
        queue("TASK-34G");
        const runner = new FakeRunner(
          planFileBehavior(async (cwd, file) => {
            await commit(cwd);
            await writeFile(file, "plan");
            await utimes(file, shifted(SECONDS_OFFSET), shifted(SECONDS_OFFSET));
          }),
        );
        await engine(runner).processNext();
        expect(planLine()).toMatch(/^Plan file: written after the first commit \(file \S+, first commit \S+\)$/);
      });

      it("notes that there is nothing to compare when the run made no commits", async () => {
        queue("TASK-34H");
        const runner = new FakeRunner(planFileBehavior((_cwd, file) => writeFile(file, "plan")));
        await engine(runner).processNext();
        expect(planLine()).toBe("Plan file: saved (no commits to compare)");
      });

      it("leaves the plan file line out and logs when the check cannot run", async () => {
        queue("TASK-34I");
        const logged: string[] = [];
        // A file where the evidence folder should be makes the plan file path fail with ENOTDIR, not ENOENT.
        const runner = new FakeRunner(
          planFileBehavior(async (_cwd, file) => {
            const folder = dirname(file);
            await rm(folder, { recursive: true, force: true });
            await writeFile(folder, "not a folder");
          }),
        );
        await engine(runner, {}, undefined, (message) => logged.push(message)).processNext();
        expect(backlog.notes).toHaveLength(1);
        expect(planLine()).toBeUndefined();
        expect(logged.some((m) => m.startsWith("could not check the plan file for run"))).toBe(true);
      });

      it("tells a resumed step that the plan file may exist", () => {
        expect(INTERRUPTED_NOTE).toContain("verification-plan.md");
        expect(INTERRUPTED_NOTE).toContain("`test -e`");
        expect(INTERRUPTED_NOTE).toContain("do not overwrite it");
      });
    });

    it("writes the verification plan to the task's Implementation Plan and lists the evidence in the notes", async () => {
      queue("TASK-35");
      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-plan",
          output: {
            ok: true,
            value: { changed: "c", verified: "v", left: "", verificationPlan: "1. AC1: run tests", evidence: "tests.log: test run" },
          },
        }),
      );
      const finished = await engine(runner).processNext();
      expect(backlog.plans).toEqual([{ taskId: "TASK-35", text: `${runPlanHeading(finished!.id)}\n\n1. AC1: run tests\n\n${runPlanEndMarker(finished!.id)}` }]);
      expect(backlog.notes[0]!.text).toContain("Evidence: tests.log: test run");
    });

    it("does not write an empty plan, and a failed plan write does not block the run", async () => {
      queue("TASK-36");
      const empty = new FakeRunner(() =>
        okResult({ output: { ok: true, value: { changed: "c", verified: "v", left: "", verificationPlan: "  ", evidence: "" } } }),
      );
      await engine(empty).processNext();
      expect(backlog.plans).toEqual([]);
      expect(backlog.notes[0]!.text).toContain("Evidence: (none saved)");

      queue("TASK-37");
      backlog.mergePlan = async () => {
        throw new Error("lock");
      };
      const runner = new FakeRunner(() =>
        okResult({ output: { ok: true, value: { changed: "c", verified: "v", left: "", verificationPlan: "plan", evidence: "" } } }),
      );
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    });

    it("appends the structured summary to the notes, prefixed with the session id", async () => {
      queue("TASK-31");
      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-xyz",
          output: { ok: true, value: { changed: "added X", verified: "ran tests", left: "nothing", verificationPlan: "plan", evidence: "tests.log: tests" } },
        }),
      );
      const finished = await engine(runner).processNext();
      expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
      expect(backlog.notes.slice(0, 1)).toEqual([
        { taskId: "TASK-31", text: "Session sess-xyz:\nChanged: added X\nVerified: ran tests\nLeft: nothing\nEvidence: tests.log: tests\nPlan file: missing" },
      ]);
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
      expect(backlog.notes).toHaveLength(2);
      expect(backlog.notes[0]!.text).toBe(
        "Session sess-abc:\nStructured summary was missing (no structured output).\nResult: I did stuff\nPlan file: missing",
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
    const run = queue("TASK-2");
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
    const run = queue("TASK-3");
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
    const run = queue("TASK-5");
    backlog.setStatus = async () => {
      throw new Error("backlog down");
    };
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(store.listSteps(run.id)).toHaveLength(1);
    expect(store.listSteps(run.id)[0]!.state).toBe(STEP_STATE.failed);
  });

  it("still blocks when the blocked comment cannot be written", async () => {
    queue("TASK-6");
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
    expect(runner.inputs[0]!.prompt).toContain(INTERRUPTED_NOTE);
    expect(runner.inputs[0]!.prompt).toContain("verification-plan.md");
    expect(runner.inputs[0]!.prompt).toContain("do not overwrite it");
    const implement = store.listSteps(run.id).filter((s) => s.role === "implement");
    expect(implement.map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    // Claim and worktree are not repeated.
    expect(backlog.comments).toHaveLength(0);
    expect(store.listSteps(run.id).filter((s) => s.role === "worktree")).toHaveLength(1);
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
    const run = queue("TASK-31");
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

    it("writes no plan for an asked step and writes the plan once after the reply resumes the session", async () => {
      const run = await askedRun("TASK-70", "Which API?");
      expect(backlog.plans).toEqual([]);
      expect(backlog.notes).toEqual([]);

      const runner = new FakeRunner(() =>
        okResult({
          sessionId: "sess-ask",
          output: { ok: true, value: { changed: "c", verified: "v", left: "", verificationPlan: "final plan", evidence: "" } },
        }),
      );
      const eng = engine(runner);
      await eng.reply(run.id, "Use v2.");
      eng.start();
      await eng.idle();
      expect(backlog.plans).toEqual([{ taskId: "TASK-70", text: `${runPlanHeading(run.id)}\n\nfinal plan\n\n${runPlanEndMarker(run.id)}` }]);
      expect(backlog.notes).toHaveLength(2);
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
    criteria: [
      { kind: "ac", number: 1, result: "pass", artifacts: ["tests/out.log"], note: "ran the suite" },
      { kind: "dod", number: 1, result: "pass", artifacts: ["docs.txt"], note: "docs read" },
    ],
    checks: [{ name: "lint", result: "pass", artifacts: ["tests/out.log"], note: "clean" }],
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
    expect(md).toContain("# Evidence for TASK-80: Title TASK-80");
    expect(md).toContain(`Branch: factory/TASK-80-r1`);
    expect(md).toContain(`Base commit: ${finished!.baseSha}`);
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
      { kind: "ac", number: 1, text: "It works", result: "pass", artifacts: ["tests/out.log"], note: "ran the suite" },
      { kind: "dod", number: 1, text: "Docs updated", result: "pass", artifacts: ["docs.txt"], note: "docs read" },
      { kind: "check", number: null, name: "lint", result: "pass", artifacts: ["tests/out.log"], note: "clean" },
    ]);
  });

  it("turns a pass that cites a missing file into a fail with the reason", async () => {
    const run = queue("TASK-82");
    const report = reportWith({ criteria: [{ kind: "ac", number: 1, result: "pass", artifacts: ["nope.log"], note: "claimed" }] });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const ac = store.listEvidenceResults(run.id).find((r) => r.kind === "ac")!;
    expect(ac).toMatchObject({ result: "fail", artifacts: [] });
    expect(ac.note).toContain('artifact "nope.log" dropped: the file does not exist');
    expect(ac.note).toContain("cites no valid artifact");
  });

  it("turns a pass that cites no artifact into a fail", async () => {
    const run = queue("TASK-83");
    const report = reportWith({ criteria: [{ kind: "ac", number: 1, result: "pass", artifacts: [], note: "trust me" }] });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    expect(store.listEvidenceResults(run.id).find((r) => r.kind === "ac")).toMatchObject({ result: "fail" });
  });

  it("keeps a fail a fail and drops only the invalid artifact of a pass that also cites a valid one", async () => {
    const run = queue("TASK-84");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, result: "fail", artifacts: ["tests/out.log", "gone.log"], note: "broke" },
        { kind: "dod", number: 1, result: "pass", artifacts: ["gone.log", "docs.txt"], note: "ok" },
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

  it("stores every item as 'no result reported' when verify has not run, and says so", async () => {
    const run = queue("TASK-86");
    await engine(new FakeRunner()).processNext();
    expect(store.listEvidenceResults(run.id).map((r) => [r.kind, r.result, r.note])).toEqual([
      ["ac", "fail", "no result reported"],
      ["dod", "fail", "no result reported"],
    ]);
    const md = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
    expect(md).toContain("Verify has not run");
    expect(evidenceNote()).toContain("0 pass, 2 fail");
    expect(evidenceNote()).toContain("Verify has not run");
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
        { kind: "ac", number: 1, result: "pass", artifacts: ["../../../state.db"], note: "" },
        { kind: "dod", number: 1, result: "pass", artifacts: ["/etc/passwd", "~/x", "link/secret.txt", "linkfile.txt"], note: "" },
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
        { kind: "ac", number: 1, result: "pass", artifacts: ["tests/out.log"], note: "" },
        { kind: "dod", number: 1, result: "pass", artifacts: ["docs.txt"], note: "" },
        { kind: "ac", number: 7, result: "pass", artifacts: ["tests/out.log"], note: "extra" },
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
      criteria: [{ kind: "ac", number: 1, result: "fail", artifacts: ["tests/out.log"], note: `broke in ${home}` }],
      checks: [{ name: "lint", result: "fail", artifacts: [], note: "x" }],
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
    const run = queue("TASK-96");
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
    const report = reportWith({ checks: [{ name, result: "fail", artifacts: [], note: "n" }] });
    await engine(new FakeRunner(sessionWith(report))).processNext();
    const text = evidenceNote();
    expect(text).toContain("check 1");
    expect(text).not.toContain("/Users/x");
    expect(text).not.toContain("injected");
    const md = await readFile(join(evidenceDirOf(run), "evidence.md"), "utf8");
    expect(md.split("\n").filter((l) => l.includes("/Users/x"))).toHaveLength(1);
    const checkRow = md.split("\n").find((l) => l.includes("/Users/x"))!;
    expect(checkRow.split("/Users/x")).toHaveLength(2);
    expect(md).not.toMatch(/^# injected heading/m);
  });

  it("counts a report entry for an item the task does not have as a fail", async () => {
    const run = queue("TASK-112");
    const report = reportWith({
      criteria: [...reportWith().criteria, { kind: "ac", number: 9, result: "pass", artifacts: ["tests/out.log"], note: "" }],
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
      criteria: [{ kind: "ac", number: 4, result: "pass", artifacts: ["tests/out.log"], note: "" }],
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
    expect(store.listEvidenceResults(run.id).every((r) => r.note === "no result reported")).toBe(true);
    expect(evidenceNote()).toContain("Verify has not run");
  });

  it("refuses factory's own files as artifacts, so a rerun cannot flip a verdict", async () => {
    const run = queue("TASK-115");
    const report = reportWith({
      criteria: [
        { kind: "ac", number: 1, result: "pass", artifacts: ["factory/git-log.txt"], note: "" },
        { kind: "dod", number: 1, result: "pass", artifacts: ["evidence.md"], note: "" },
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
        { kind: "ac", number: 1, result: "pass", artifacts: ["tests/out.log"], note: "first" },
        { kind: "ac", number: 1, result: "fail", artifacts: [], note: "second" },
        { kind: "dod", number: 1, result: "pass", artifacts: ["docs.txt"], note: "" },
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
