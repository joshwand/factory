import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import { git } from "../git/exec.js";
import { createRunWorktree, mergeRun } from "../git/worktrees.js";
import type { SessionRunner } from "../runner/types.js";
import { Store, type Project, type Run } from "../store/index.js";
import { makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import { APPROVE_ERROR_CODE, ENGINE_EVENT, RUN_STATE, STEP_ROLE, STEP_STATE } from "./constants.js";
import { ApproveError, RunEngine, type EngineBacklog } from "./engine.js";
import { mergeEvidenceDir, type MergeStepOutput } from "./merge.js";

const VERSION = "v-test";
const TASK_ID = "TASK-1";
const TASK_TITLE = "Add the feature";
const TASK_FILE = "backlog/tasks/task-1.md";
const ACTOR = "web";
const TESTS_PASS_ON_MERGED_TREE = "test -f feature.txt && test -f base.txt && echo merged-tree-ok";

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
  readable = true;

  constructor(private readonly repo: string) {}

  async persist(): Promise<void> {
    const file = join(this.repo, TASK_FILE);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(
      file,
      JSON.stringify({ status: this.status, ac: this.acceptanceCriteria, dod: this.definitionOfDone, summary: this.finalSummary, comments: this.comments }, null, 1),
    );
  }
  async getTask(taskId: string) {
    if (!this.readable) throw new Error("task file is missing");
    return {
      id: taskId,
      title: TASK_TITLE,
      status: this.status,
      assignees: [],
      labels: [],
      dependencies: [],
      path: TASK_FILE,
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
  async appendNotes() {
    return { status: "applied" } as const;
  }
  async mergePlan() {
    return { status: "applied" } as const;
  }
  async setFinalSummary(_taskId: string, text: string) {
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
    resolveProject: async () => ({
      path: repo,
      config: testConfig(projectConfig),
      backlogDir: "backlog",
      backlog: backlog as unknown as EngineBacklog,
    }),
  });
  engines.push(engine);
  return engine;
}

/** An awaiting-human run whose branch has one commit adding feature.txt, with stored step results and evidence. */
async function awaitingRun(branchFiles: Record<string, string> = { "feature.txt": "feature\n" }): Promise<Run> {
  const wt = await createRunWorktree({
    mainCheckout: repo,
    factoryHome: home,
    projectSlug: "proj",
    taskId: TASK_ID,
    runNumber: 1,
    baseBranch: "main",
  });
  for (const [file, content] of Object.entries(branchFiles)) await writeFile(join(wt.path, file), content);
  await commitAll(wt.path, "feature work");
  const run = store.createRun({ projectId: project.id, taskId: TASK_ID, state: RUN_STATE.awaitingHuman, factoryVersion: VERSION });
  store.updateRun(run.id, { branch: wt.branch, worktreePath: wt.path, baseSha: wt.baseSha });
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

describe("merge step: a restart during the merge finishes it once (TASK-64 AC7)", () => {
  const closeCommits = async (): Promise<number> => Number(await runGit(repo, "rev-list", "--count", "--grep", `^Close ${TASK_ID}$`, "main"));

  it("after the merge commit was made but before anything was recorded: no second merge commit, one close commit", async () => {
    const run = await awaitingRun();
    await approveRunState(run);
    const merged = await mergeRun({ mainCheckout: repo, factoryHome: home, branch: run.branch!, baseBranch: "main", message: `Merge ${TASK_ID}: ${TASK_TITLE}` });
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
    const merged = await mergeRun({ mainCheckout: repo, factoryHome: home, branch: run.branch!, baseBranch: "main", message: `Merge ${TASK_ID}` });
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
