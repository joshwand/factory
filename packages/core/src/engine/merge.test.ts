import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import { git } from "../git/exec.js";
import { createRunWorktree, mergeRun } from "../git/worktrees.js";
import type { SessionRunner } from "../runner/types.js";
import { Store, type Project, type Run } from "../store/index.js";
import { makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import { APPROVE_ERROR_CODE, ENGINE_EVENT, RESOLVE_CONFLICTS_ERROR_CODE, RUN_CONFLICT_RESOLVE_EVENT, RUN_STATE, STEP_ROLE, STEP_STATE } from "./constants.js";
import { ApproveError, RoundError, RunEngine, type EngineBacklog } from "./engine.js";
import { hasReplyableQuestion } from "./open-questions.js";
import { mergeEvidenceDir, type MergeStepOutput } from "./merge.js";

const VERSION = "v-test";
const TASK_ID = "TASK-1";
const TASK_TITLE = "Add the feature";
const TASK_FILE = "backlog/tasks/task-1.md";
const ACTOR = "web";
const TESTS_PASS_ON_MERGED_TREE = "test -f feature.txt && test -f base.txt && echo merged-tree-ok";

const followUpFile = (id: string): string => `backlog/tasks/${id.toLowerCase()}.md`;

interface Item {
  index: number;
  text: string;
  checked: boolean;
}

/** A backlog that keeps the task in memory and rewrites the task file in the main checkout on every write, as the CLI does. */
class FileBacklog {
  status: string = TEST_STATUSES.review;
  acceptanceCriteria: Item[] = [
    { index: 1, text: "It works", checked: false },
    { index: 2, text: "It scales", checked: false },
  ];
  definitionOfDone: Item[] = [
    { index: 1, text: "Docs updated", checked: false },
    { index: 2, text: "Changelog written", checked: false },
  ];
  finalSummary: string | null = null;
  comments: string[] = [];
  statusCalls: string[] = [];
  labels: string[] = [];
  /** Labels the first read reports instead of the current ones, as a read made before a label write would. */
  staleFirstRead: string[] | undefined;
  readable = true;
  /** Path the task reports for its file; a path outside the checkout makes the close commit impossible. */
  taskPath = TASK_FILE;
  /** Makes the final summary write fail. */
  failFinalSummary = false;
  finalSummaryCalls = 0;
  /** Tasks created through createTask, in order. */
  created: { id: string; title: string; description: string; dependsOn: readonly string[] }[] = [];
  /** Makes the next createTask calls fail, and how many are left to fail. */
  failCreates = 0;

  constructor(private readonly repo: string) {}

  async persist(): Promise<void> {
    const file = join(this.repo, TASK_FILE);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(
      file,
      JSON.stringify({ status: this.status, ac: this.acceptanceCriteria, dod: this.definitionOfDone, summary: this.finalSummary, comments: this.comments, labels: this.labels }, null, 1),
    );
  }
  async createTask(input: { title: string; description: string; dependsOn?: readonly string[] }) {
    if (this.failCreates > 0) {
      this.failCreates--;
      throw new Error("backlog create failed");
    }
    const id = `TASK-${100 + this.created.length}`;
    this.created.push({ id, title: input.title, description: input.description, dependsOn: input.dependsOn ?? [] });
    await writeFile(join(this.repo, followUpFile(id)), JSON.stringify(input));
    return { id };
  }
  async getTask(taskId: string) {
    if (!this.readable) throw new Error("task file is missing");
    const labels = this.staleFirstRead ?? this.labels;
    this.staleFirstRead = undefined;
    return {
      id: taskId,
      title: TASK_TITLE,
      status: this.status,
      assignees: [],
      labels: [...labels],
      dependencies: [],
      path: taskId === TASK_ID ? this.taskPath : followUpFile(taskId),
      comments: [],
      acceptanceCriteria: this.acceptanceCriteria,
      definitionOfDone: this.definitionOfDone,
      references: [],
    } as never;
  }
  async setStatus(_taskId: string, status: string) {
    this.statusCalls.push(status);
    this.status = status;
    await this.persist();
    return { status: "applied" } as const;
  }
  async addComment(_taskId: string, text: string) {
    this.comments.push(text);
    await this.persist();
    return { status: "applied" } as const;
  }
  async setLabels(_taskId: string, labels: { add: readonly string[]; remove: readonly string[] }) {
    this.labels = [...this.labels.filter((l) => !labels.remove.includes(l)), ...labels.add];
    await this.persist();
    return { status: "applied" } as const;
  }
  async appendNotes() {
    return { status: "applied" } as const;
  }
  async mergePlan() {
    return { status: "applied" } as const;
  }
  async setFinalSummary(_taskId: string, text: string) {
    this.finalSummaryCalls++;
    if (this.failFinalSummary) throw new Error("backlog write failed");
    this.finalSummary = text;
    await this.persist();
    return { status: "applied" } as const;
  }
  async checkItems(_taskId: string, items: { ac: readonly number[]; dod: readonly number[] }) {
    for (const item of this.acceptanceCriteria) if (items.ac.includes(item.index)) item.checked = true;
    for (const item of this.definitionOfDone) if (items.dod.includes(item.index)) item.checked = true;
    await this.persist();
    return { status: "applied" } as const;
  }
}

let home: string;
let repo: string;
let store: Store;
let project: Project;
let backlog: FileBacklog;
let projectConfig: Record<string, unknown>;
let engines: RunEngine[];
let projectAvailable: boolean;

const runGit = async (cwd: string, ...args: string[]): Promise<string> => (await git(cwd, args)).trim();
const commitAll = async (cwd: string, message: string): Promise<void> => {
  await runGit(cwd, "add", "-A");
  await runGit(cwd, "commit", "-q", "-m", message);
};
const mainTip = (): Promise<string> => runGit(repo, "rev-parse", "main");
const countOnMain = async (...args: string[]): Promise<number> => Number(await runGit(repo, "rev-list", "--count", ...args, "main"));

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-merge-home-"));
  repo = await makeGitRepo("factory-merge-repo-");
  await runGit(repo, "config", "user.name", "Test");
  await runGit(repo, "config", "user.email", "test@example.com");
  await runGit(repo, "config", "commit.gpgsign", "false");
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: repo, slug: "proj" });
  backlog = new FileBacklog(repo);
  projectConfig = {};
  engines = [];
  projectAvailable = true;
  await writeFile(join(repo, "README.md"), "one\ntwo\nthree\n");
  await backlog.persist();
  await commitAll(repo, "add readme and task");
});

afterEach(async () => {
  for (const engine of engines) await engine.stop();
  store.close();
  await rm(home, { recursive: true, force: true });
  await rm(repo, { recursive: true, force: true });
});

function newEngine(): RunEngine {
  const engine = new RunEngine({
    store,
    runner: {} as SessionRunner,
    factoryHome: home,
    factoryVersion: VERSION,
    budgets: budgetsSchema.parse({}),
    models: modelsSchema.parse({}),
    webPort: () => 1,
    env: process.env,
    resolveProject: async () =>
      projectAvailable
        ? {
            path: repo,
            config: testConfig(projectConfig),
            backlogDir: "backlog",
            backlog: backlog as unknown as EngineBacklog,
          }
        : undefined,
  });
  engines.push(engine);
  return engine;
}

/** An awaiting-human run whose branch has one commit adding feature.txt, with stored step results and evidence. */
async function awaitingRun(branchFiles: Record<string, string> = { "feature.txt": "feature\n" }, targetBranch?: string): Promise<Run> {
  const wt = await createRunWorktree({
    mainCheckout: repo,
    factoryHome: home,
    projectSlug: "proj",
    taskId: TASK_ID,
    runNumber: 1,
    baseBranch: "main",
    targetBranch: targetBranch ?? "main",
  });
  for (const [file, content] of Object.entries(branchFiles)) await writeFile(join(wt.path, file), content);
  await commitAll(wt.path, "feature work");
  const run = store.createRun({ projectId: project.id, taskId: TASK_ID, state: RUN_STATE.awaitingHuman, factoryVersion: VERSION });
  store.updateRun(run.id, { branch: wt.branch, worktreePath: wt.path, baseSha: wt.baseSha, ...(targetBranch ? { targetBranch } : {}) });
  const implement = store.createStep({ runId: run.id, role: STEP_ROLE.implement, state: STEP_STATE.done, startedAt: Date.now() });
  store.saveStepOutput(implement.id, { changed: "added feature.txt", verified: "ran the checks", left: "", verificationPlan: "plan", evidence: "" });
  const review = store.createStep({ runId: run.id, role: STEP_ROLE.review, state: STEP_STATE.done, startedAt: Date.now() });
  store.saveStepOutput(review.id, { review: "full review", blocking: false, summary: "Nothing blocks merging." });
  const base = { name: null, artifacts: [], note: "" };
  store.replaceEvidenceResults(run.id, [
    { ...base, kind: "ac", number: 1, text: "It works", result: "pass" },
    { ...base, kind: "ac", number: 2, text: "It scales", result: "fail" },
    { ...base, kind: "dod", number: 1, text: "Docs updated", result: "pass" },
    { ...base, kind: "dod", number: 2, text: "Changelog written", result: "fail" },
  ]);
  return store.getRun(run.id)!;
}

/** Approves the run and lets the engine finish what it does for it. */
async function approveAndWait(run: Run, engine: RunEngine = newEngine()): Promise<Run> {
  await engine.approveRun(run.id, ACTOR);
  engine.start();
  await engine.idle();
  await engine.stop();
  return store.getRun(run.id)!;
}

const mergeOutput = (runId: number): MergeStepOutput => store.latestStepOutput(runId, STEP_ROLE.merge, STEP_STATE.done) as MergeStepOutput;
const refusal = (runId: number) => {
  const output = mergeOutput(runId);
  if (output.status !== "refused") throw new Error(`expected a refusal, got ${JSON.stringify(output)}`);
  return output;
};

describe("approveRun (TASK-64 AC1: approving in any other state, or an unknown run, is refused and changes nothing)", () => {
  it("refuses an unknown run", async () => {
    await expect(newEngine().approveRun(999, ACTOR)).rejects.toMatchObject({ name: "ApproveError", code: APPROVE_ERROR_CODE.notFound });
  });

  it.each([RUN_STATE.queued, RUN_STATE.blocked, RUN_STATE.implement, RUN_STATE.merging, RUN_STATE.done, RUN_STATE.aborted])(
    "refuses a run in state %s and changes nothing",
    async (state) => {
      const run = store.createRun({ projectId: project.id, taskId: TASK_ID, state, factoryVersion: VERSION });
      const eventsBefore = store.listEvents({ projectId: project.id }).length;
      const error = await newEngine().approveRun(run.id, ACTOR).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApproveError);
      expect((error as ApproveError).code).toBe(APPROVE_ERROR_CODE.notAwaitingHuman);
      expect(store.getRun(run.id)!.state).toBe(state);
      expect(store.listDecisions(run.id)).toEqual([]);
      expect(store.listEvents({ projectId: project.id })).toHaveLength(eventsBefore);
    },
  );

  it("refuses a run that waits for the reply to an agent question and changes nothing", async () => {
    const run = await awaitingRun();
    const step = store.createStep({ runId: run.id, role: STEP_ROLE.verify, state: STEP_STATE.asked, startedAt: Date.now() });
    store.addQuestion({ runId: run.id, stepId: step.id, question: "Which one?" });
    const error = await newEngine().approveRun(run.id, ACTOR).catch((e: unknown) => e);
    expect((error as ApproveError).code).toBe(APPROVE_ERROR_CODE.openQuestion);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(store.listDecisions(run.id)).toEqual([]);
  });

  it("refuses while the engine is stopping", async () => {
    const run = await awaitingRun();
    const engine = newEngine();
    engine.start();
    await engine.stop();
    await expect(engine.approveRun(run.id, ACTOR)).rejects.toMatchObject({ code: APPROVE_ERROR_CODE.stopping });
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
  });

  it("records an approve decision with the actor and puts the run in merging (AC2)", async () => {
    const run = await awaitingRun();
    await newEngine().approveRun(run.id, ACTOR);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.merging);
    const decisions = store.listDecisions(run.id);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ kind: "approve", comment: `approved by ${ACTOR}` });
    expect(decisions[0]!.at).toBeGreaterThan(0);
  });
});

describe("merge step: a clean merge (TASK-64 AC2 and AC6)", () => {
  it("builds a no-ff merge commit named for the task, closes the task and marks the run done", async () => {
    const run = await awaitingRun();
    const before = await mainTip();
    const finished = await approveAndWait(run);

    expect(finished.state).toBe(RUN_STATE.done);
    const output = mergeOutput(run.id);
    expect(output).toMatchObject({ status: "merged", testsRan: false });
    if (output.status !== "merged") return;
    expect(output.testLog).toBeUndefined();
    const parents = (await runGit(repo, "rev-list", "--parents", "-n1", output.mergeSha)).split(" ");
    expect(parents).toHaveLength(3);
    expect(parents[1]).toBe(before);
    expect(await runGit(repo, "log", "-1", "--format=%s", output.mergeSha)).toBe(`Merge ${TASK_ID}: ${TASK_TITLE}`);
    expect(await readFile(join(repo, "feature.txt"), "utf8")).toBe("feature\n");
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
    expect(store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.merge).map((s) => s.state)).toEqual([STEP_STATE.done]);
  });

  it("removes the run's worktree and branch", async () => {
    const run = await awaitingRun();
    await approveAndWait(run);
    expect(existsSync(run.worktreePath!)).toBe(false);
    expect(await runGit(repo, "branch", "--list", run.branch!)).toBe("");
    expect(await runGit(repo, "for-each-ref", "refs/factory")).toBe("");
  });

  it("ticks only the criteria and DoD items the evidence shows as passed, and sets the task done", async () => {
    const run = await awaitingRun();
    await approveAndWait(run);
    expect(backlog.acceptanceCriteria.map((i) => i.checked)).toEqual([true, false]);
    expect(backlog.definitionOfDone.map((i) => i.checked)).toEqual([true, false]);
    expect(backlog.status).toBe(TEST_STATUSES.done);
  });

  it("does not tick an item whose text changed after the evidence was stored", async () => {
    const run = await awaitingRun();
    backlog.acceptanceCriteria[0]!.text = "It works differently now";
    await approveAndWait(run);
    expect(backlog.acceptanceCriteria.map((i) => i.checked)).toEqual([false, false]);
    expect(backlog.definitionOfDone.map((i) => i.checked)).toEqual([true, false]);
  });

  describe("a run with statement rows", () => {
    /** Replaces the stored results with shoulds and verify verdicts: AC 1 pass, AC 2 qualified pass, DoD 1 pass, DoD 2 pass that factory rejected. */
    const withRows = async (): Promise<Run> => {
      const run = await awaitingRun();
      store.replaceEvidenceResults(run.id, []);
      const should = (title: string, source: "ac" | "dod", number: number) => ({ kind: "should" as const, title, data: { source, number }, author: "factory" });
      const [ac1, ac2, dod1, dod2] = store.addStatements(run.id, null, 1, [
        should("It works", "ac", 1),
        should("It scales", "ac", 2),
        should("Docs updated", "dod", 1),
        should("Changelog written", "dod", 2),
      ]);
      const verdict = (replyTo: string, status: string, author = "verify:m") => ({ kind: "verdict" as const, title: status, replyTo: [replyTo], status, author });
      const verify = store.createStep({ runId: run.id, role: STEP_ROLE.verify, state: STEP_STATE.done, startedAt: Date.now() });
      store.addStatements(run.id, verify.id, 1, [verdict(ac1!.ref, "pass"), verdict(ac2!.ref, "qualified pass"), verdict(dod1!.ref, "pass"), verdict(dod2!.ref, "pass")]);
      const evidence = store.createStep({ runId: run.id, role: STEP_ROLE.evidence, state: STEP_STATE.done, startedAt: Date.now() });
      store.addStatements(run.id, evidence.id, 1, [verdict(dod2!.ref, "fail", "factory")]);
      return run;
    };

    it("ticks a plain pass only: not a qualified pass and not a pass factory rejected", async () => {
      const run = await withRows();
      await approveAndWait(run);
      expect(backlog.acceptanceCriteria.map((i) => i.checked)).toEqual([true, false]);
      expect(backlog.definitionOfDone.map((i) => i.checked)).toEqual([true, false]);
      expect(backlog.status).toBe(TEST_STATUSES.done);
    });

    it("does not tick an item whose text changed after verify", async () => {
      const run = await withRows();
      backlog.acceptanceCriteria[0]!.text = "It works differently now";
      await approveAndWait(run);
      expect(backlog.acceptanceCriteria.map((i) => i.checked)).toEqual([false, false]);
    });
  });

  it("ticks nothing when the evidence has no stored results", async () => {
    const run = await awaitingRun();
    store.replaceEvidenceResults(run.id, []);
    await approveAndWait(run);
    expect(backlog.acceptanceCriteria.every((i) => !i.checked)).toBe(true);
    expect(backlog.status).toBe(TEST_STATUSES.done);
  });

  it("writes a final summary from stored data: work summary, review, merge commit", async () => {
    const run = await awaitingRun();
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    expect(backlog.finalSummary).toContain(`Merged by factory run ${run.id}`);
    expect(backlog.finalSummary).toContain(output.mergeSha);
    expect(backlog.finalSummary).toContain("Changed: added feature.txt");
    expect(backlog.finalSummary).toContain("Verified: ran the checks");
    expect(backlog.finalSummary).toContain("Review: nothing blocked merging. Nothing blocks merging.");
    expect(backlog.finalSummary).not.toContain("Merge-time tests");
    expect(backlog.comments.at(-1)).toContain(`merged: ${output.mergeSha}`);
  });

  it("leaves the task done when it already was, without setting the status again", async () => {
    const run = await awaitingRun();
    backlog.status = TEST_STATUSES.done;
    await approveAndWait(run);
    expect(backlog.statusCalls).toEqual([]);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.done);
  });

  it("still merges and finishes when the task cannot be read", async () => {
    const run = await awaitingRun();
    backlog.readable = false;
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.done);
    const output = mergeOutput(run.id);
    expect(output).toMatchObject({ status: "merged", closeSha: null });
    expect(finished.outcome).toContain("close-out incomplete");
    expect(await readFile(join(repo, "feature.txt"), "utf8")).toBe("feature\n");
  });
});

describe("merge step: the close commit (TASK-64 AC6)", () => {
  it("commits the task file alone as 'Close TASK-1' and leaves other uncommitted edits uncommitted", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "README.md"), "one\ntwo\nthree\nmy edit\n");
    await writeFile(join(repo, "notes.txt"), "untracked\n");
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    expect(output.closeSha).not.toBeNull();
    expect(await mainTip()).toBe(output.closeSha);
    expect(await runGit(repo, "log", "-1", "--format=%s")).toBe(`Close ${TASK_ID}`);
    expect(await runGit(repo, "show", "--name-only", "--format=", output.closeSha!)).toBe(TASK_FILE);
    const status = await runGit(repo, "status", "--porcelain");
    expect(status).toMatch(/M README.md/);
    expect(status).toContain("?? notes.txt");
    expect(await readFile(join(repo, "README.md"), "utf8")).toContain("my edit");
    expect(JSON.parse(await runGit(repo, "show", `${output.closeSha}:${TASK_FILE}`)).status).toBe(TEST_STATUSES.done);
  });
});

describe("merge step: the run label at close-out", () => {
  it("removes the factory label, and only that one, before the close commit", async () => {
    const run = await awaitingRun();
    backlog.labels = ["keep-me", "factory:merging", "no-feature-branch"];
    await backlog.persist();
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    const committed = JSON.parse(await runGit(repo, "show", `${output.closeSha}:${TASK_FILE}`));
    expect(committed.labels).toEqual(["keep-me", "no-feature-branch"]);
  });
});

describe("merge step: the run label when the merge-start read is stale", () => {
  it("removes the label the task has at close-out, not the one it had when the merge started", async () => {
    const run = await awaitingRun();
    backlog.labels = ["keep-me", "factory:merging"];
    backlog.staleFirstRead = ["keep-me", "factory:awaiting-human"];
    await backlog.persist();
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    const committed = JSON.parse(await runGit(repo, "show", `${output.closeSha}:${TASK_FILE}`));
    expect(committed.labels).toEqual(["keep-me"]);
  });
});

describe("merge step: tests when base moved (TASK-64 AC3)", () => {
  async function moveBase(): Promise<void> {
    await writeFile(join(repo, "base.txt"), "base moved\n");
    await commitAll(repo, "base moves");
  }

  it("runs setup and verify.tests on the merged tree, saves the log, and advances base when they pass", async () => {
    const run = await awaitingRun();
    await moveBase();
    projectConfig = { verify: { tests: TESTS_PASS_ON_MERGED_TREE }, worktree: { setup: ["echo setup-ran"] } };
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    expect(output).toMatchObject({ status: "merged", testsRan: true, testLog: "merge/attempt-1-tests.log" });
    expect(await readFile(join(mergeEvidenceDir(home, run.id), "attempt-1-tests.log"), "utf8")).toContain("merged-tree-ok");
    expect(await readFile(join(mergeEvidenceDir(home, run.id), "attempt-1-setup-01.log"), "utf8")).toContain("setup-ran");
    expect(backlog.finalSummary).toContain("Merge-time tests passed");
    expect(backlog.finalSummary).toContain("merge/attempt-1-tests.log");
    expect(await readFile(join(repo, "feature.txt"), "utf8")).toBe("feature\n");
  });

  it("leaves base unchanged, saves the log and returns to awaiting-human when the tests fail", async () => {
    const run = await awaitingRun();
    await moveBase();
    const before = await mainTip();
    projectConfig = { verify: { tests: "echo boom-output; exit 3" } };
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(await mainTip()).toBe(before);
    expect(existsSync(join(repo, "feature.txt"))).toBe(false);
    const output = refusal(run.id);
    expect(output).toMatchObject({ reason: "tests-failed", testLog: "merge/attempt-1-tests.log" });
    expect(output.detail).toContain("exited with code 3");
    expect(await readFile(join(mergeEvidenceDir(home, run.id), "attempt-1-tests.log"), "utf8")).toContain("boom-output");
    expect(backlog.comments.at(-1)).toContain("merge refused: tests-failed");
    expect(existsSync(run.worktreePath!)).toBe(true);
    expect(backlog.status).toBe(TEST_STATUSES.review);
  });

  it("refuses when a merge-time setup command fails, with the setup log", async () => {
    const run = await awaitingRun();
    await moveBase();
    projectConfig = { verify: { tests: "true" }, worktree: { setup: ["echo setup-broke; exit 2"] } };
    await approveAndWait(run);
    const output = refusal(run.id);
    expect(output.reason).toBe("tests-failed");
    expect(output.detail).toContain("setup");
    expect(output.testLog).toBe("merge/attempt-1-setup-01.log");
  });

  it("does not run the tests when base has not moved", async () => {
    const run = await awaitingRun();
    const marker = join(home, "tests-ran.marker");
    projectConfig = { verify: { tests: `touch ${marker}` } };
    await approveAndWait(run);
    expect(mergeOutput(run.id)).toMatchObject({ status: "merged", testsRan: false });
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(mergeEvidenceDir(home, run.id))).toBe(false);
  });

  it("merges after a refusal when approved again, with a new attempt log", async () => {
    const run = await awaitingRun();
    await moveBase();
    projectConfig = { verify: { tests: "exit 1" } };
    const engine = newEngine();
    expect((await approveAndWait(run, engine)).state).toBe(RUN_STATE.awaitingHuman);
    projectConfig = { verify: { tests: TESTS_PASS_ON_MERGED_TREE } };
    const finished = await approveAndWait(run, newEngine());
    expect(finished.state).toBe(RUN_STATE.done);
    expect(mergeOutput(run.id)).toMatchObject({ status: "merged", testsRan: true, testLog: "merge/attempt-2-tests.log" });
    expect(store.listDecisions(run.id).map((d) => d.kind)).toEqual(["approve", "approve"]);
    expect(store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.merge)).toHaveLength(2);
  });
});

describe("merge step: refusals leave the run awaiting the human (TASK-64 AC4 and AC5)", () => {
  it("lists the conflicted files and leaves base unchanged", async () => {
    const run = await awaitingRun({ "README.md": "one\nBRANCH\nthree\n" });
    await writeFile(join(repo, "README.md"), "one\nBASE\nthree\n");
    await commitAll(repo, "base edit");
    const before = await mainTip();
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "conflict", files: ["README.md"] });
    expect(await mainTip()).toBe(before);
    expect(backlog.comments.at(-1)).toContain("merge refused: conflict");
    expect(backlog.comments.at(-1)).toContain("- README.md");
    expect(await runGit(repo, "worktree", "list", "--porcelain")).not.toContain("tmp/merge-");
  });

  it("merges when the main checkout has unrelated local edits, and keeps them uncommitted", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "README.md"), "one\ntwo\nthree\nunrelated edit\n");
    await writeFile(join(repo, "scratch.txt"), "untracked\n");
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.done);
    expect(await readFile(join(repo, "README.md"), "utf8")).toContain("unrelated edit");
    const status = await runGit(repo, "status", "--porcelain");
    expect(status).toMatch(/M README.md/);
    expect(status).toContain("?? scratch.txt");
    const changedByMerge = await runGit(repo, "diff", "--name-only", "HEAD~2", "HEAD");
    expect(changedByMerge.split("\n").sort()).toEqual([TASK_FILE, "feature.txt"].sort());
  });

  it("refuses with git's message when the main checkout has local edits to a file the merge changes", async () => {
    const run = await awaitingRun({ "README.md": "one\ntwo\nthree\nfrom the branch\n" });
    await writeFile(join(repo, "README.md"), "my local edit\n");
    const before = await mainTip();
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    const output = refusal(run.id);
    expect(output.reason).toBe("local-changes");
    expect(output.detail).toContain("README.md");
    expect(await mainTip()).toBe(before);
    expect(await readFile(join(repo, "README.md"), "utf8")).toBe("my local edit\n");
    expect(backlog.comments.at(-1)).toContain("merge refused: local-changes");
  });

  it("refuses when the main checkout is not on base, and merges once it is back on base and approved again", async () => {
    const run = await awaitingRun();
    await runGit(repo, "checkout", "-q", "-b", "other");
    const before = await runGit(repo, "rev-parse", "main");
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "main-not-on-base" });
    expect(refusal(run.id).detail).toContain("other");
    expect(await runGit(repo, "rev-parse", "main")).toBe(before);
    expect(await runGit(repo, "for-each-ref", "refs/factory/pending-merge")).not.toBe("");

    await runGit(repo, "checkout", "-q", "main");
    const again = await approveAndWait(run, newEngine());
    expect(again.state).toBe(RUN_STATE.done);
    expect(await runGit(repo, "for-each-ref", "refs/factory/pending-merge")).toBe("");
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
  });
});

const FEATURE = "feature/TASK-0";

describe("merge step: a subtask run merges into its feature branch", () => {
  it("moves the feature branch, leaves main and its dirty checkout alone, and closes the task on main", async () => {
    const run = await awaitingRun({ "feature.txt": "feature\n" }, FEATURE);
    await writeFile(join(repo, "README.md"), "local edit\n");
    const before = await mainTip();
    const finished = await approveAndWait(run);

    expect(finished.state).toBe(RUN_STATE.done);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error(JSON.stringify(output));
    expect(output.targetBranch).toBe(FEATURE);
    expect(await runGit(repo, "rev-parse", FEATURE)).toBe(output.mergeSha);
    expect(await runGit(repo, "show", `${FEATURE}:feature.txt`)).toBe("feature");
    expect(await runGit(repo, "rev-list", "--count", "--merges", FEATURE)).toBe("1");
    // The code is not on main; only the close commit is.
    expect(await runGit(repo, "rev-parse", "main~1")).toBe(before);
    expect(existsSync(join(repo, "feature.txt"))).toBe(false);
    expect(await runGit(repo, "log", "-1", "--format=%s", "main")).toBe(`Close ${TASK_ID}`);
    expect(await runGit(repo, "diff", "--name-only", "main~1", "main")).toBe(TASK_FILE);
    expect(await readFile(join(repo, "README.md"), "utf8")).toBe("local edit\n");
    expect(backlog.status).toBe(TEST_STATUSES.done);
    expect(backlog.finalSummary).toContain(FEATURE);
    expect(backlog.comments.at(-1)).toContain(`branch: ${FEATURE}`);
    expect(existsSync(run.worktreePath!)).toBe(false);
  });

  it("refuses with target-checked-out, naming the worktree, and returns to awaiting-human; merges after the branch is released", async () => {
    const run = await awaitingRun({ "feature.txt": "feature\n" }, FEATURE);
    await runGit(repo, "checkout", "-q", FEATURE);
    const tip = await runGit(repo, "rev-parse", FEATURE);
    const finished = await approveAndWait(run);

    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "target-checked-out" });
    expect(refusal(run.id).detail).toContain(repo);
    expect(refusal(run.id).detail).toContain(FEATURE);
    expect(await runGit(repo, "rev-parse", FEATURE)).toBe(tip);

    await runGit(repo, "checkout", "-q", "main");
    const again = await approveAndWait(run, newEngine());
    expect(again.state).toBe(RUN_STATE.done);
    expect(await runGit(repo, "rev-list", "--count", "--merges", FEATURE)).toBe("1");
    expect(await runGit(repo, "for-each-ref", "refs/factory/pending-merge")).toBe("");
  });

  it("treats a run with no stored target as targeting base", async () => {
    const run = await awaitingRun();
    expect(run.targetBranch).toBeNull();
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.done);
    const output = mergeOutput(run.id);
    expect(output).toMatchObject({ status: "merged", targetBranch: "main" });
    expect(existsSync(join(repo, "feature.txt"))).toBe(true);
  });
});

describe("merge step: a restart during the merge finishes it once (TASK-64 AC7)", () => {
  const closeCommits = async (): Promise<number> => Number(await runGit(repo, "rev-list", "--count", "--grep", `^Close ${TASK_ID}$`, "main"));

  it("after the merge commit was made but before anything was recorded: no second merge commit, one close commit", async () => {
    const run = await awaitingRun();
    await approveRunState(run);
    const merged = await mergeRun({ mainCheckout: repo, factoryHome: home, branch: run.branch!, baseBranch: "main", targetBranch: "main", message: `Merge ${TASK_ID}: ${TASK_TITLE}` });
    if (merged.status !== "merged") throw new Error("expected merged");

    const finished = await resume(run);
    expect(finished.state).toBe(RUN_STATE.done);
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
    expect(await closeCommits()).toBe(1);
    expect(mergeOutput(run.id)).toMatchObject({ status: "merged", mergeSha: merged.mergeSha });
    expect(backlog.status).toBe(TEST_STATUSES.done);
  });

  it("after the merge and the close-out writes but before the close commit: one close commit, writes not repeated", async () => {
    const run = await awaitingRun();
    await approveRunState(run);
    const merged = await mergeRun({ mainCheckout: repo, factoryHome: home, branch: run.branch!, baseBranch: "main", targetBranch: "main", message: `Merge ${TASK_ID}` });
    if (merged.status !== "merged") throw new Error("expected merged");
    store.appendEvent({ projectId: project.id, taskId: TASK_ID, kind: ENGINE_EVENT.merged, payload: { runId: run.id, mergeSha: merged.mergeSha, testsRan: false } });
    await backlog.setStatus(TASK_ID, TEST_STATUSES.done);
    store.appendEvent({ projectId: project.id, taskId: TASK_ID, kind: ENGINE_EVENT.closeWritten, payload: { runId: run.id } });
    backlog.statusCalls = [];

    const finished = await resume(run);
    expect(finished.state).toBe(RUN_STATE.done);
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
    expect(await closeCommits()).toBe(1);
    expect(backlog.statusCalls).toEqual([]);
    expect(backlog.comments).toEqual([]);
  });

  it("after the close commit: no second merge commit and no second close commit", async () => {
    const run = await awaitingRun();
    await approveAndWait(run);
    const tipAfter = await mainTip();
    expect(await closeCommits()).toBe(1);
    store.updateRun(run.id, { state: RUN_STATE.merging });

    const finished = await resume(run);
    expect(finished.state).toBe(RUN_STATE.done);
    expect(await mainTip()).toBe(tipAfter);
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
    expect(await closeCommits()).toBe(1);
  });

  it("interrupts a merge step left running and finishes it on the next start", async () => {
    const run = await awaitingRun();
    await approveRunState(run);
    store.createStep({ runId: run.id, role: STEP_ROLE.merge, state: STEP_STATE.running, startedAt: Date.now() });
    const finished = await resume(run);
    expect(finished.state).toBe(RUN_STATE.done);
    expect(store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.merge).map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
  });

  /** Puts the run in merging with its decision, as approveRun would, without starting an engine. */
  async function approveRunState(run: Run): Promise<void> {
    await newEngine().approveRun(run.id, ACTOR);
  }

  /** What factoryd does after a restart: a new engine starts and picks up the run left in merging. */
  async function resume(run: Run): Promise<Run> {
    const engine = newEngine();
    engine.start();
    await engine.idle();
    await engine.stop();
    return store.getRun(run.id)!;
  }
});

describe("engine ordering", () => {
  it("processes a merging run before a queued run", async () => {
    const run = await awaitingRun();
    const queued = store.createRun({ projectId: project.id, taskId: "TASK-2", state: RUN_STATE.queued, factoryVersion: VERSION });
    expect(queued.id).not.toBe(run.id);
    await newEngine().approveRun(run.id, ACTOR);
    expect(newEngine().nextRun()?.id).toBe(run.id);
  });
});

/** Installs a post-merge hook that commits to main in the main checkout on every merge, as another process would while a merge is built. */
async function installBaseMovingHook(): Promise<string> {
  const hook = join(repo, ".git", "hooks", "post-merge");
  const script = ["#!/bin/sh", "unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE", `cd "${repo}"`, 'echo "$(date +%s%N)" >> moved.txt', "git add moved.txt", 'git commit -q -m "moved while building"'];
  await writeFile(hook, `${script.join("\n")}\n`);
  await chmod(hook, 0o755);
  return hook;
}

const mergeWorktrees = async (): Promise<string> => (await runGit(repo, "worktree", "list", "--porcelain")).split("\n").filter((l) => l.includes("/tmp/merge-")).join("\n");

describe("merge step: errors refuse the merge instead of blocking the run", () => {
  it("turns a git failure while building into a merge-failed refusal and merges when approved again", async () => {
    const run = await awaitingRun();
    const realBranch = run.branch!;
    store.updateRun(run.id, { branch: "factory/no-such-branch" });
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    const output = refusal(run.id);
    expect(output.reason).toBe("merge-failed");
    expect(output.detail).toContain("no-such-branch");
    expect(backlog.comments.at(-1)).toContain("merge refused: merge-failed");
    expect(await mergeWorktrees()).toBe("");

    store.updateRun(run.id, { branch: realBranch });
    expect((await approveAndWait(run, newEngine())).state).toBe(RUN_STATE.done);
  });

  it("refuses with merge-failed when base keeps moving past the build limit", async () => {
    const run = await awaitingRun();
    const hook = await installBaseMovingHook();
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "merge-failed" });
    expect(refusal(run.id).detail).toContain("main kept moving");
    expect(await mergeWorktrees()).toBe("");

    await rm(hook);
    expect((await approveAndWait(run, newEngine())).state).toBe(RUN_STATE.done);
  });

  it("refuses with merge-failed when a file error stops the merge tests, and removes the temporary worktree", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "base.txt"), "base moved\n");
    await commitAll(repo, "base moves");
    projectConfig = { verify: { tests: "true" } };
    await mkdir(join(home, "runs", String(run.id), "evidence"), { recursive: true });
    await writeFile(mergeEvidenceDir(home, run.id), "a file where the folder should be");
    const before = await mainTip();
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id).reason).toBe("merge-failed");
    expect(await mainTip()).toBe(before);
    expect(await mergeWorktrees()).toBe("");
  });

  it("refuses with merge-failed, not blocked, when the project no longer resolves", async () => {
    const run = await awaitingRun();
    await newEngine().approveRun(run.id, ACTOR);
    projectAvailable = false;
    const engine = newEngine();
    engine.start();
    await engine.idle();
    await engine.stop();
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "merge-failed" });
    expect(refusal(run.id).detail).toContain("not available");

    projectAvailable = true;
    expect((await approveAndWait(run, newEngine())).state).toBe(RUN_STATE.done);
  });
});

describe("merge step: engine stop", () => {
  it("kills the running tests, removes the temporary worktree and leaves the run merging with the step interrupted, then redoes the merge on restart", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "base.txt"), "base moved\n");
    await commitAll(repo, "base moves");
    const started = join(home, "tests-started");
    const pidFile = join(home, "tests-pid");
    projectConfig = { verify: { tests: `echo $$ > ${pidFile}; touch ${started}; sleep 60` } };
    const before = await mainTip();
    const engine = newEngine();
    await engine.approveRun(run.id, ACTOR);
    engine.start();
    for (let waited = 0; !existsSync(started); waited += 50) {
      if (waited > 20_000) throw new Error("the merge tests did not start");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const stopped = Date.now();
    await engine.stop();
    expect(Date.now() - stopped).toBeLessThan(10_000);

    const pid = Number((await readFile(pidFile, "utf8")).trim());
    expect(() => process.kill(pid, 0)).toThrow();
    expect(await mergeWorktrees()).toBe("");
    expect(await mainTip()).toBe(before);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.merging);
    expect(store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.merge).map((s) => s.state)).toEqual([STEP_STATE.interrupted]);

    projectConfig = { verify: { tests: TESTS_PASS_ON_MERGED_TREE } };
    const finished = await resumeMerging(run);
    expect(finished.state).toBe(RUN_STATE.done);
    expect(await runGit(repo, "rev-list", "--count", "--merges", "main")).toBe("1");
  });

  it("removes merge worktrees an earlier process left under the factory home when the engine starts", async () => {
    const tempRoot = join(home, "tmp", "merge-leftover");
    await mkdir(tempRoot, { recursive: true });
    await runGit(repo, "worktree", "add", "--detach", join(tempRoot, "wt"), "main");
    expect(await mergeWorktrees()).toContain("merge-leftover");
    const engine = newEngine();
    engine.start();
    await engine.idle();
    await engine.stop();
    expect(await mergeWorktrees()).toBe("");
    expect(existsSync(tempRoot)).toBe(false);
  });
});

/** What factoryd does after a restart: a new engine starts and picks up the run left in merging. */
async function resumeMerging(run: Run): Promise<Run> {
  const engine = newEngine();
  engine.start();
  await engine.idle();
  await engine.stop();
  return store.getRun(run.id)!;
}

describe("merge step: uncommitted changes in the run worktree", () => {
  it("refuses, lists the files and changes nothing when a tracked file has uncommitted edits", async () => {
    const run = await awaitingRun();
    await writeFile(join(run.worktreePath!, "README.md"), "edited by the agent, never committed\n");
    const before = await mainTip();
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "uncommitted-changes", files: ["README.md"] });
    expect(backlog.comments.at(-1)).toContain("merge refused: uncommitted-changes");
    expect(await mainTip()).toBe(before);
    expect(existsSync(run.worktreePath!)).toBe(true);
    expect(await readFile(join(run.worktreePath!, "README.md"), "utf8")).toBe("edited by the agent, never committed\n");
    expect(store.listEvents({ projectId: project.id }).some((e) => e.kind === ENGINE_EVENT.merged)).toBe(false);
  });

  it("merges when the worktree has only untracked files", async () => {
    const run = await awaitingRun();
    await writeFile(join(run.worktreePath!, "scratch.txt"), "untracked\n");
    expect((await approveAndWait(run)).state).toBe(RUN_STATE.done);
  });
});

describe("merge step: records that the tests passed before base advances", () => {
  const events = (kind: string) => store.listEvents({ projectId: project.id }).filter((e) => e.kind === kind);

  it("writes run.mergeTested with the merge commit and test log before run.merged", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "base.txt"), "base moved\n");
    await commitAll(repo, "base moves");
    projectConfig = { verify: { tests: TESTS_PASS_ON_MERGED_TREE } };
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    const [tested] = events(ENGINE_EVENT.mergeTested);
    expect(tested!.payload).toMatchObject({ runId: run.id, mergeSha: output.mergeSha, testLog: "merge/attempt-1-tests.log" });
    const [mergedEvent] = events(ENGINE_EVENT.merged);
    expect(tested!.id).toBeLessThan(mergedEvent!.id);
  });

  it("writes nothing when the tests fail", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "base.txt"), "base moved\n");
    await commitAll(repo, "base moves");
    projectConfig = { verify: { tests: "exit 1" } };
    await approveAndWait(run);
    expect(events(ENGINE_EVENT.mergeTested)).toEqual([]);
  });

  it("after a crash between the fast-forward and run.merged, the record says the tests ran and passed", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "base.txt"), "base moved\n");
    await commitAll(repo, "base moves");
    projectConfig = { verify: { tests: TESTS_PASS_ON_MERGED_TREE } };
    await newEngine().approveRun(run.id, ACTOR);
    const merged = await mergeRun({ mainCheckout: repo, factoryHome: home, branch: run.branch!, baseBranch: "main", targetBranch: "main", message: `Merge ${TASK_ID}: ${TASK_TITLE}` });
    if (merged.status !== "merged") throw new Error("expected merged");
    store.appendEvent({
      projectId: project.id,
      taskId: TASK_ID,
      kind: ENGINE_EVENT.mergeTested,
      payload: { runId: run.id, mergeSha: merged.mergeSha, testLog: "merge/attempt-1-tests.log" },
    });
    expect((await resumeMerging(run)).state).toBe(RUN_STATE.done);
    expect(mergeOutput(run.id)).toMatchObject({ status: "merged", mergeSha: merged.mergeSha, testsRan: true, testLog: "merge/attempt-1-tests.log" });
    expect(backlog.finalSummary).toContain("Merge-time tests passed");
  });

  it("ignores a test record for a different merge commit", async () => {
    const run = await awaitingRun();
    await newEngine().approveRun(run.id, ACTOR);
    const merged = await mergeRun({ mainCheckout: repo, factoryHome: home, branch: run.branch!, baseBranch: "main", targetBranch: "main", message: `Merge ${TASK_ID}` });
    if (merged.status !== "merged") throw new Error("expected merged");
    store.appendEvent({ projectId: project.id, taskId: TASK_ID, kind: ENGINE_EVENT.mergeTested, payload: { runId: run.id, mergeSha: "0".repeat(40), testLog: "merge/x.log" } });
    await resumeMerging(run);
    expect(mergeOutput(run.id)).toMatchObject({ status: "merged", testsRan: false });
  });
});

describe("merge step: close-out writes are recorded once they were attempted", () => {
  it("records run.closeWritten when a write failed, and a restart does not repeat the writes", async () => {
    const run = await awaitingRun();
    backlog.failFinalSummary = true;
    backlog.taskPath = "../outside-the-checkout.md";
    const first = await approveAndWait(run);
    expect(first.state).toBe(RUN_STATE.done);
    expect(first.outcome).toContain("final summary: backlog write failed");
    const written = () => store.listEvents({ projectId: project.id }).filter((e) => e.kind === ENGINE_EVENT.closeWritten);
    expect(written()).toHaveLength(1);
    expect(store.listEvents({ projectId: project.id }).some((e) => e.kind === ENGINE_EVENT.closed)).toBe(false);
    const callsBefore = { summary: backlog.finalSummaryCalls, comments: backlog.comments.length, statuses: backlog.statusCalls.length };

    backlog.failFinalSummary = false;
    store.updateRun(run.id, { state: RUN_STATE.merging });
    await resumeMerging(run);
    expect(backlog.finalSummaryCalls).toBe(callsBefore.summary);
    expect(backlog.comments).toHaveLength(callsBefore.comments);
    expect(backlog.statusCalls).toHaveLength(callsBefore.statuses);
    expect(written()).toHaveLength(1);
    expect(await runGit(repo, "rev-list", "--count", "--grep", `^Close ${TASK_ID}$`, "main")).toBe("0");
  });
});

describe("approveRun uses the same open-question rule as the run summary", () => {
  it("approves a run whose only open question is on a step a reply can no longer answer", async () => {
    const run = await awaitingRun();
    const asked = store.createStep({ runId: run.id, role: STEP_ROLE.implement, state: STEP_STATE.asked, startedAt: Date.now() });
    store.addQuestion({ runId: run.id, stepId: asked.id, question: "Old question?" });
    store.createStep({ runId: run.id, role: STEP_ROLE.verify, state: STEP_STATE.done, startedAt: Date.now() });
    expect(hasReplyableQuestion(store, store.getRun(run.id)!)).toBe(false);
    await newEngine().approveRun(run.id, ACTOR);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.merging);
  });

  it("refuses exactly when hasReplyableQuestion is true", async () => {
    const run = await awaitingRun();
    const asked = store.createStep({ runId: run.id, role: STEP_ROLE.verify, state: STEP_STATE.asked, startedAt: Date.now() });
    store.addQuestion({ runId: run.id, stepId: asked.id, question: "Which one?" });
    expect(hasReplyableQuestion(store, store.getRun(run.id)!)).toBe(true);
    await expect(newEngine().approveRun(run.id, ACTOR)).rejects.toMatchObject({ code: APPROVE_ERROR_CODE.openQuestion });
  });
});

describe("merge step: the final summary covers every round", () => {
  it("lists each implement and fix summary, oldest first", async () => {
    const run = await awaitingRun();
    store.updateRun(run.id, { round: 2 });
    const fix = store.createStep({ runId: run.id, role: STEP_ROLE.fix, state: STEP_STATE.done, startedAt: Date.now() });
    store.saveStepOutput(fix.id, { changed: "fixed the review finding", verified: "reran the checks", left: "", evidence: "" });
    await approveAndWait(run);
    const summary = backlog.finalSummary!;
    expect(summary).toContain("Round 1:");
    expect(summary).toContain("Round 2:");
    expect(summary.indexOf("Changed: added feature.txt")).toBeGreaterThan(-1);
    expect(summary.indexOf("Changed: added feature.txt")).toBeLessThan(summary.indexOf("Changed: fixed the review finding"));
  });
});

/** Stores the Check after merge lines the evidence step would have stored for the run's current round. */
function storeLines(run: Run, lines: { requirements: string[]; check: string }[], round: number = run.round): void {
  store.appendEvent({ projectId: project.id, taskId: TASK_ID, kind: ENGINE_EVENT.checkAfterMerge, payload: { runId: run.id, round, lines } });
}

describe("merge step: follow-up tasks for Check after merge lines (TASK-82.7)", () => {
  const LINES = [
    { requirements: ["AC4 next implement step"], check: "Confirm the next real implement step uses the new prompt" },
    { requirements: [], check: 'Look at "quoted" text; it\'s fine' },
  ];

  it("creates one task per line, linked to the run's task, and commits their files with the close commit", async () => {
    const run = await awaitingRun();
    storeLines(run, LINES);
    await approveAndWait(run);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    expect(backlog.created).toHaveLength(2);
    expect(backlog.created.map((t) => t.dependsOn)).toEqual([[TASK_ID], [TASK_ID]]);
    expect(backlog.created[0]!.title).toBe(`Check after merge: ${LINES[0]!.check}`);
    expect(backlog.created[0]!.description).toContain(LINES[0]!.check);
    expect(backlog.created[0]!.description).toContain("AC4 next implement step");
    expect(backlog.created[0]!.description).toContain(`Follow-up of ${TASK_ID}, run ${run.id}`);
    expect(backlog.created[1]!.description).toContain(LINES[1]!.check);
    expect(output.closeOutProblems).toBeUndefined();
    const committed = (await runGit(repo, "show", "--name-only", "--format=", output.closeSha!)).split("\n").sort();
    expect(committed).toEqual([TASK_FILE, followUpFile("TASK-100"), followUpFile("TASK-101")].sort());
    expect(await runGit(repo, "status", "--porcelain")).toBe("");
  });

  it("creates no task when the stored lines are empty", async () => {
    const run = await awaitingRun();
    storeLines(run, []);
    await approveAndWait(run);
    expect(mergeOutput(run.id)).toMatchObject({ status: "merged" });
    expect(backlog.created).toEqual([]);
    expect(await runGit(repo, "show", "--name-only", "--format=", "HEAD")).toBe(TASK_FILE);
  });

  it("creates no task when the evidence stored nothing", async () => {
    const run = await awaitingRun();
    await approveAndWait(run);
    expect(backlog.created).toEqual([]);
  });

  it("uses only the lines of the run's final round", async () => {
    const run = await awaitingRun();
    store.updateRun(run.id, { round: 2 });
    storeLines(run, [{ requirements: ["old"], check: "stale check" }], 1);
    storeLines(run, [{ requirements: ["new"], check: "final check" }], 2);
    await approveAndWait(store.getRun(run.id)!);
    expect(backlog.created.map((t) => t.title)).toEqual(["Check after merge: final check"]);
  });

  it("clips a long check in the title and keeps the whole text in the description", async () => {
    const run = await awaitingRun();
    const long = "x".repeat(300);
    storeLines(run, [{ requirements: ["R1"], check: long }]);
    await approveAndWait(run);
    expect(backlog.created[0]!.title.length).toBeLessThan(120);
    expect(backlog.created[0]!.description).toContain(long);
  });

  it("does not create a task again for a line an earlier attempt already created", async () => {
    const run = await awaitingRun();
    storeLines(run, LINES);
    backlog.failCreates = 0;
    await backlog.createTask({ title: "first", description: "d" });
    store.appendEvent({ projectId: project.id, taskId: TASK_ID, kind: ENGINE_EVENT.followUpCreated, payload: { runId: run.id, index: 0, taskId: "TASK-100" } });
    await approveAndWait(run);
    expect(backlog.created.map((t) => t.id)).toEqual(["TASK-100", "TASK-101"]);
    expect(backlog.created[1]!.description).toContain(LINES[1]!.check);
  });

  it("still finishes the run done when a create fails, and lists the failure", async () => {
    const run = await awaitingRun();
    storeLines(run, LINES);
    backlog.failCreates = 1;
    const finished = await approveAndWait(run);
    expect(finished.state).toBe(RUN_STATE.done);
    const output = mergeOutput(run.id);
    if (output.status !== "merged") throw new Error("expected merged");
    expect(output.closeOutProblems?.join("\n")).toContain(`creating a follow-up task for "${LINES[0]!.check}": backlog create failed`);
    expect(backlog.created).toHaveLength(1);
    expect(await runGit(repo, "status", "--porcelain")).toBe("");
  });

  it("creates nothing when the merge is refused, and one set after the merge that follows", async () => {
    const run = await awaitingRun();
    storeLines(run, LINES);
    await runGit(repo, "checkout", "-q", "-b", "elsewhere");
    await approveAndWait(run);
    expect(refusal(run.id).reason).toBeDefined();
    expect(backlog.created).toEqual([]);
    await runGit(repo, "checkout", "-q", "main");
    await approveAndWait(store.getRun(run.id)!);
    expect(backlog.created).toHaveLength(2);
  });
});

describe("resolveMergeConflicts (TASK-136: a conflict refusal can start a conflict fix round)", () => {
  const BASE_EDIT = "one\nBASE\nthree\n";
  const BRANCH_EDIT = "one\nBRANCH\nthree\n";

  /** A run whose approve was refused for a conflict on README.md. */
  async function conflictRefused(): Promise<Run> {
    const run = await awaitingRun({ "README.md": BRANCH_EDIT });
    await writeFile(join(repo, "README.md"), BASE_EDIT);
    await commitAll(repo, "base edit");
    const refused = await approveAndWait(run);
    expect(refused.state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id)).toMatchObject({ reason: "conflict" });
    return store.getRun(run.id)!;
  }

  const resolveEvents = (runId: number) => store.listEvents({ projectId: project.id }).filter((e) => e.kind === RUN_CONFLICT_RESOLVE_EVENT && (e.payload as { runId: number }).runId === runId);
  const roundEvents = (runId: number) => store.listEvents({ projectId: project.id }).filter((e) => e.kind === ENGINE_EVENT.roundStarted && (e.payload as { runId: number }).runId === runId);

  it("starts no round on its own after the refusal", async () => {
    const run = await conflictRefused();
    const engine = newEngine();
    engine.start();
    await engine.idle();
    await engine.stop();
    const after = store.getRun(run.id)!;
    expect(after.state).toBe(RUN_STATE.awaitingHuman);
    expect(after.round).toBe(run.round);
    expect(existsSync(join(run.worktreePath!, ".git"))).toBe(true);
    await expect(runGit(run.worktreePath!, "rev-parse", "-q", "--verify", "MERGE_HEAD")).rejects.toBeDefined();
    expect(resolveEvents(run.id)).toEqual([]);
    expect(roundEvents(run.id)).toEqual([]);
  });

  it("merges the current base tip into the worktree with markers and starts a conflict fix round with the comment", async () => {
    const run = await conflictRefused();
    const tip = await mainTip();
    const result = await newEngine().resolveMergeConflicts(run.id, "  keep both  ", "web");
    expect(result).toEqual({ round: run.round + 1, outcome: "fix" });

    const after = store.getRun(run.id)!;
    expect(after.state).toBe(RUN_STATE.fix);
    expect(after.round).toBe(run.round + 1);
    expect(after.baseSha).toBe(tip);
    expect(await runGit(run.worktreePath!, "rev-parse", "MERGE_HEAD")).toBe(tip);
    expect(await runGit(run.worktreePath!, "diff", "--name-only", "--diff-filter=U")).toBe("README.md");
    expect(await readFile(join(run.worktreePath!, "README.md"), "utf8")).toContain("<<<<<<<");

    const started = roundEvents(run.id).at(0)!.payload as { round: number; from: string; fix: { source: string; comment?: string; statements: string[] } };
    expect(started).toMatchObject({ round: run.round + 1, from: "fix", fix: { source: "conflict", comment: "keep both" } });
    expect(resolveEvents(run.id)[0]!.payload).toMatchObject({ actor: "web", round: run.round + 1, to: tip, files: ["README.md"], comment: "keep both" });

    const note = store.listStatements(run.id).find((r) => r.author === "operator");
    expect(note).toMatchObject({ kind: "note", body: "keep both", round: run.round + 1 });
    const factoryNote = store.listStatements(run.id).find((r) => r.author === "factory" && r.data && (r.data as { source?: string }).source === "conflict");
    expect(factoryNote!.body).toContain("- README.md");
    expect(backlog.comments.at(-1)).toContain("merge conflict fix requested by: web");
    expect(backlog.comments.at(-1)).toContain("comment: keep both");
  });

  it("starts the round without an operator note when the comment is blank, and records the cli actor", async () => {
    const run = await conflictRefused();
    await newEngine().resolveMergeConflicts(run.id, "   ", "cli");
    expect(store.listStatements(run.id).filter((r) => r.author === "operator")).toEqual([]);
    expect(resolveEvents(run.id)[0]!.payload).toMatchObject({ actor: "cli" });
    expect(resolveEvents(run.id)[0]!.payload).not.toHaveProperty("comment");
    expect((roundEvents(run.id)[0]!.payload as { fix: object }).fix).not.toHaveProperty("comment");
    expect(store.listDecisions(run.id).map((d) => d.kind)).toEqual(["approve"]);
  });

  it("does not use up an automatic fix round", async () => {
    const run = await conflictRefused();
    projectConfig = { review: { maxFixRounds: 0 } };
    await expect(newEngine().resolveMergeConflicts(run.id, "", "web")).resolves.toMatchObject({ outcome: "fix" });
    const sources = roundEvents(run.id).map((e) => (e.payload as { fix?: { source: string } }).fix?.source);
    expect(sources.filter((s) => s === "review" || s === "verify")).toEqual([]);
  });

  it("uses the newest base tip when base moved again after the refusal", async () => {
    const run = await conflictRefused();
    await writeFile(join(repo, "other.txt"), "other\n");
    await commitAll(repo, "base moves again");
    const tip = await mainTip();
    await newEngine().resolveMergeConflicts(run.id, "", "web");
    expect(store.getRun(run.id)!.baseSha).toBe(tip);
    expect(await runGit(run.worktreePath!, "rev-parse", "MERGE_HEAD")).toBe(tip);
  });

  it("reuses a merge an earlier attempt left in progress instead of merging again", async () => {
    const run = await conflictRefused();
    const tip = await mainTip();
    await git(run.worktreePath!, ["merge", "--no-ff", "-m", "manual", tip]).catch(() => undefined);
    const headBefore = await runGit(run.worktreePath!, "rev-parse", "HEAD");
    await newEngine().resolveMergeConflicts(run.id, "", "web");
    expect(await runGit(run.worktreePath!, "rev-parse", "HEAD")).toBe(headBefore);
    expect(resolveEvents(run.id)[0]!.payload).toMatchObject({ files: ["README.md"], to: tip });
  });

  it("keeps a clean merge and starts a verify round when the conflict is gone", async () => {
    const run = await conflictRefused();
    await writeFile(join(repo, "README.md"), "one\ntwo\nthree\n");
    await writeFile(join(repo, "other.txt"), "other\n");
    await commitAll(repo, "base undoes its edit");
    const tip = await mainTip();
    const result = await newEngine().resolveMergeConflicts(run.id, "note", "web");
    expect(result.outcome).toBe("verify");
    expect(store.getRun(run.id)).toMatchObject({ state: RUN_STATE.verify, round: run.round + 1, baseSha: tip });
    expect(await runGit(run.worktreePath!, "merge-base", "--is-ancestor", tip, "HEAD").then(() => true)).toBe(true);
    expect((roundEvents(run.id)[0]!.payload as { from: string }).from).toBe("verify");
    expect(backlog.comments.at(-1)).toContain("merge of the current base tip was clean");
  });

  it("refuses a run whose merge was refused for another reason and changes nothing", async () => {
    const run = await awaitingRun();
    await writeFile(join(repo, "base.txt"), "base\n");
    await commitAll(repo, "base moves");
    projectConfig = { verify: { tests: "exit 1" } };
    await approveAndWait(run);
    expect(refusal(run.id).reason).toBe("tests-failed");
    const eventsBefore = store.listEvents({ projectId: project.id }).length;
    await expect(newEngine().resolveMergeConflicts(run.id, "x", "web")).rejects.toMatchObject({ name: "ResolveConflictsError", code: RESOLVE_CONFLICTS_ERROR_CODE.notConflicted });
    expect(store.listEvents({ projectId: project.id })).toHaveLength(eventsBefore);
    expect(store.getRun(run.id)!.round).toBe(run.round);
  });

  it("refuses an unknown run, an open question, a second call and a stopping engine", async () => {
    await expect(newEngine().resolveMergeConflicts(999, "", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.notFound });

    const run = await conflictRefused();
    const engine = newEngine();
    const first = engine.resolveMergeConflicts(run.id, "", "web");
    await expect(engine.resolveMergeConflicts(run.id, "", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.busy });
    await first;
    await expect(engine.resolveMergeConflicts(run.id, "", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.notConflicted });
    expect(roundEvents(run.id)).toHaveLength(1);

    const stopped = newEngine();
    stopped.start();
    await stopped.stop();
    await expect(stopped.resolveMergeConflicts(run.id, "", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.stopping });
  });

  it("undoes a fresh conflicting merge when the round cannot start", async () => {
    const run = await conflictRefused();
    const head = await runGit(run.worktreePath!, "rev-parse", "HEAD");
    const engine = newEngine();
    vi.spyOn(engine, "startRound").mockImplementation(() => {
      throw new RoundError("not-startable", "run changed");
    });
    await expect(engine.resolveMergeConflicts(run.id, "x", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.busy });
    await expect(runGit(run.worktreePath!, "rev-parse", "-q", "--verify", "MERGE_HEAD")).rejects.toBeDefined();
    expect(await runGit(run.worktreePath!, "rev-parse", "HEAD")).toBe(head);
    expect(await runGit(run.worktreePath!, "status", "--porcelain")).toBe("");
    expect(store.getRun(run.id)).toMatchObject({ state: RUN_STATE.awaitingHuman, round: run.round, baseSha: run.baseSha });
    expect(resolveEvents(run.id)).toEqual([]);
  });

  it("removes the merge commit of a clean merge when the round cannot start", async () => {
    const run = await conflictRefused();
    await writeFile(join(repo, "README.md"), "one\ntwo\nthree\n");
    await writeFile(join(repo, "other.txt"), "other\n");
    await commitAll(repo, "base undoes its edit");
    const head = await runGit(run.worktreePath!, "rev-parse", "HEAD");
    const engine = newEngine();
    vi.spyOn(engine, "startRound").mockImplementation(() => {
      throw new RoundError("stopping", "the engine is shutting down");
    });
    await expect(engine.resolveMergeConflicts(run.id, "", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.stopping });
    expect(await runGit(run.worktreePath!, "rev-parse", "HEAD")).toBe(head);
  });

  it("reuses a pending merge whose paths are all resolved but not committed, starting the fix round with the refusal's files", async () => {
    const run = await conflictRefused();
    await git(run.worktreePath!, ["merge", "--no-ff", "-m", "manual", await mainTip()]).catch(() => undefined);
    await writeFile(join(run.worktreePath!, "README.md"), "one\nBOTH\nthree\n");
    await runGit(run.worktreePath!, "add", "README.md");
    const result = await newEngine().resolveMergeConflicts(run.id, "", "web");
    expect(result.outcome).toBe("fix");
    expect(resolveEvents(run.id)[0]!.payload).toMatchObject({ files: ["README.md"] });
    expect(await runGit(run.worktreePath!, "rev-parse", "MERGE_HEAD")).toBe(await mainTip());
  });

  it("merges the feature branch tip and names it in the fix text when the run targets a feature branch", async () => {
    const FEATURE = "feature/TASK-9";
    await runGit(repo, "branch", FEATURE, "main");
    const run = await awaitingRun({ "README.md": BRANCH_EDIT }, FEATURE);
    await runGit(repo, "update-ref", `refs/heads/${FEATURE}`, await (async () => {
      const tmp = join(home, "feature-wt");
      await runGit(repo, "worktree", "add", "-q", "--detach", tmp, FEATURE);
      await writeFile(join(tmp, "README.md"), BASE_EDIT);
      await commitAll(tmp, "feature edit");
      const tip = await runGit(tmp, "rev-parse", "HEAD");
      await runGit(repo, "worktree", "remove", "--force", tmp);
      return tip;
    })());
    const tip = await runGit(repo, "rev-parse", FEATURE);
    expect((await approveAndWait(run)).state).toBe(RUN_STATE.awaitingHuman);
    expect(refusal(run.id).reason).toBe("conflict");
    await newEngine().resolveMergeConflicts(run.id, "", "web");
    expect(await runGit(run.worktreePath!, "rev-parse", "MERGE_HEAD")).toBe(tip);
    const note = store.listStatements(run.id).find((r) => r.author === "factory" && (r.data as { source?: string } | null)?.source === "conflict")!;
    expect(note.body).toContain(`feature branch \`${FEATURE}\``);
  });

  it("reports a git failure as merge-failed and starts no round", async () => {
    const run = await conflictRefused();
    await writeFile(join(run.worktreePath!, "other.txt"), "local\n");
    await writeFile(join(repo, "other.txt"), "base\n");
    await commitAll(repo, "base adds other.txt");
    await expect(newEngine().resolveMergeConflicts(run.id, "", "web")).rejects.toMatchObject({ code: RESOLVE_CONFLICTS_ERROR_CODE.mergeFailed });
    expect(store.getRun(run.id)).toMatchObject({ state: RUN_STATE.awaitingHuman, round: run.round });
    expect(roundEvents(run.id)).toEqual([]);
  });
});
