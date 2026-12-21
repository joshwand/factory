import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  OPERATOR_QUESTION_SERVER,
  OPERATOR_QUESTION_TOOL,
  REPLY_ERROR_CODE,
  RUN_STATE,
  ReplyError,
  type SessionResult,
  type SessionRunInput,
  type SessionRunner,
  resolveBacklogExecutable,
  type Run,
  type Store,
} from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callFactoryd, findFactorydEndpoint } from "./factoryd-client.js";
import { startFactoryd } from "./factoryd.js";
import { runReplyCommand } from "./reply.js";
import { silentLogger, type Logger } from "./logger.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

const run = promisify(execFile);
const NODE_VERSION = "25.2.1";
const STATUSES = ["To Do", "In Progress", "In Review", "Done"];
const FACTORY_YML = `statusMap: { ready: "To Do", active: "In Progress", review: "In Review", done: "Done" }\n`;
const WAIT_MS = 30_000;
const WAIT_POLL_MS = 50;
const TEST_TIMEOUT_MS = 90_000;

const okResult: SessionResult = {
  sessionId: "sess-fake",
  exitSubtype: "success",
  limitHit: null,
  isError: false,
  error: null,
  resultText: "done",
  turns: 1,
  costUsd: 0.01,
};

/** What a verify session returns: a valid report with nothing in it. */
const verifyResult: SessionResult = {
  ...okResult,
  output: { ok: true, value: { writeUp: "verified", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] } },
};

/** What a review session returns: a valid review that blocks nothing. */
const reviewResult: SessionResult = {
  ...okResult,
  output: { ok: true, value: { review: "Looks fine.", blocking: false, summary: "Nothing blocks merging." } },
};

/** What a plan session returns: a valid plan with no context. */
const planResult: SessionResult = {
  ...okResult,
  output: {
    ok: true,
    value: {
      implementationPlan: "1. do it",
      verificationPlan: "### AC1\nwill check",
      context: [],
      contextEmptyReason: "nothing to load first",
      existingPlan: { verdict: "none", reason: "no plan" },
    },
  },
};

/** Hands the verify result's report in through the submit_report tool of the factory MCP server, as a verify agent does. */
async function submitVerifyReport(input: SessionRunInput): Promise<void> {
  const server = input.mcpServers?.factory as unknown as {
    instance: { _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }> };
  };
  await server.instance._registeredTools.submit_report!.handler((verifyResult.output as { value: unknown }).value, {});
}

class FakeRunner implements SessionRunner {
  /** Inputs of implement sessions; verify and review sessions answer with canned results and are not recorded. */
  inputs: SessionRunInput[] = [];
  constructor(private readonly behavior: (input: SessionRunInput) => Promise<SessionResult> = async () => okResult) {}
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    if (input.step === "verify") {
      await submitVerifyReport(input as SessionRunInput);
      return verifyResult as SessionResult<T>;
    }
    if (input.step === "review") return reviewResult as SessionResult<T>;
    if (input.step === "plan") return planResult as SessionResult<T>;
    this.inputs.push(input as SessionRunInput);
    return (await this.behavior(input as SessionRunInput)) as SessionResult<T>;
  }
}

/** Run states a waiting test treats as a dead end: the run will not move on by itself. */
const DEAD_END_RUN_STATES: readonly string[] = [RUN_STATE.blocked, RUN_STATE.aborted];

/** Stores of the daemons the current test started; waitFor watches their runs. */
const watchedStores: Store[] = [];

/** Starts a factoryd for a test and registers its store so waitFor can see runs that block or fail. */
async function startTestDaemon(options: Parameters<typeof startFactoryd>[0]): Promise<Awaited<ReturnType<typeof startFactoryd>>> {
  const daemon = await startFactoryd(options);
  watchedStores.push(daemon.store);
  const shutdown = daemon.shutdown.bind(daemon);
  daemon.shutdown = async () => {
    const at = watchedStores.indexOf(daemon.store);
    if (at >= 0) watchedStores.splice(at, 1);
    await shutdown();
  };
  return daemon;
}

interface WaitForOptions {
  timeoutMs?: number;
  /** Dead-end run states the test drives a run into on purpose, so reaching them is not a failure. */
  allowStates?: readonly string[];
}

/** Why a dead-end run stopped: the abort decision's comment for an aborted run, else the run's outcome. */
function deadEndReason(store: Store, r: Run): string {
  const abort = r.state === RUN_STATE.aborted ? store.listDecisions(r.id).findLast((d) => d.kind === "abort") : undefined;
  return abort?.comment ?? r.outcome ?? "no reason recorded";
}

/** Describes the first watched run in a dead-end state that the caller did not allow, or undefined when there is none. */
function findDeadEndRun(allowStates: readonly string[]): string | undefined {
  for (const store of watchedStores) {
    for (const r of store.listRuns({})) {
      if (DEAD_END_RUN_STATES.includes(r.state) && !allowStates.includes(r.state)) {
        return `run ${r.id} (${r.taskId}) is ${r.state}: ${deadEndReason(store, r)}`;
      }
    }
  }
  return undefined;
}

async function waitFor(check: () => boolean, options: WaitForOptions = {}): Promise<void> {
  const { timeoutMs = WAIT_MS, allowStates = [] } = options;
  const start = Date.now();
  while (!check()) {
    const deadEnd = findDeadEndRun(allowStates);
    if (deadEnd !== undefined) throw new Error(`waiting for a run state, but ${deadEnd}`);
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, WAIT_POLL_MS));
  }
}

/** Waits for the run to park in awaiting-plan, then approves its plan through the engine as the CLI does. */
async function approvePlan(daemon: Awaited<ReturnType<typeof startFactoryd>>): Promise<void> {
  await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-plan"));
  const run = daemon.store.listRuns({}).find((r) => r.state === "awaiting-plan")!;
  await daemon.engine.approvePlan(run.id, "cli");
}

const git = (cwd: string, ...args: string[]) =>
  run("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd });

/** A temp git project with an initialised backlog, a review status, and one triggered task. */
async function makeProject(dir: string): Promise<void> {
  await git(dir, "init", "-q", "-b", "main");
  await writeFile(path.join(dir, ".tool-versions"), `nodejs ${NODE_VERSION}\n`);
  await writeFile(path.join(dir, "factory.yml"), FACTORY_YML);
  await writeFile(path.join(dir, "CLAUDE.md"), "Run the app with `pnpm dev` and drive it in a browser.\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "initial");
  const env = { ...process.env, BACKLOG_CWD: dir, ASDF_NODEJS_VERSION: NODE_VERSION };
  const backlog = (...args: string[]) => run(resolveBacklogExecutable(), args, { cwd: dir, env });
  await backlog("init", "--defaults", "--agent-instructions", "none", "--auto-open-browser", "false", "demo");
  const configPath = path.join(dir, "backlog", "config.yml");
  const config = (await readFile(configPath, "utf8")).replace(/^statuses:.*$/m, `statuses: ${JSON.stringify(STATUSES)}`);
  await writeFile(configPath, config);
  await backlog("task", "create", "Fake task", "-a", "@factory", "-s", "To Do");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "backlog");
}

let home: string;
let projectDir: string;
beforeEach(async () => {
  home = await makeTempHome();
  projectDir = await makeTempHome();
});
afterEach(async () => {
  watchedStores.length = 0;
  await removeDir(home);
  await removeDir(projectDir);
});

/** How often the by-hand status edit is tried when the backlog CLI says another process holds the task, and the wait between tries. */
const EDIT_ATTEMPTS = 8;
const EDIT_RETRY_MS = 250;

/** Runs `backlog task edit TASK-1 -s <status>`, trying again when the CLI reports that another process is modifying the task (the daemon writes to the same task file). */
async function editTaskStatusWithRetry(env: NodeJS.ProcessEnv, status: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await run(resolveBacklogExecutable(), ["task", "edit", "TASK-1", "-s", status], { cwd: projectDir, env });
      return;
    } catch (err) {
      if (attempt >= EDIT_ATTEMPTS || !String((err as { stderr?: string }).stderr ?? err).includes("being modified by another process")) throw err;
      await new Promise((r) => setTimeout(r, EDIT_RETRY_MS));
    }
  }
}

describe("factoryd run engine", () => {
  it("processes a run queued by the watcher to awaiting-human", async () => {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    const runner = new FakeRunner();
    const daemon = await startTestDaemon({ home, webPort: 0, version: "test", log: silentLogger, runner });
    try {
      await approvePlan(daemon);
      await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-human"));
      const finished = daemon.store.listRuns({})[0]!;
      expect(finished.taskId).toBe("TASK-1");
      expect(runner.inputs).toHaveLength(1);
      expect(runner.inputs[0]!.cwd).toBe(finished.worktreePath);
      expect(runner.inputs[0]!.signal).toBeDefined();
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);

  it("writes run and step transitions to the daemon log", async () => {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    const lines: string[] = [];
    const record = (level: string) => (message: string, fields?: Record<string, unknown>) => {
      lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
    };
    const log: Logger = { debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") };
    const daemon = await startTestDaemon({ home, webPort: 0, version: "test", log, runner: new FakeRunner() });
    try {
      await approvePlan(daemon);
      await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-human"));
      const runId = daemon.store.listRuns({})[0]!.id;
      const logged = (text: string) => lines.some((l) => l.includes(text) && l.includes(`"taskId":"TASK-1"`) && l.includes(`"runId":${runId}`));
      expect(logged(`info run state changed`)).toBe(true);
      expect(lines.some((l) => l.includes(`"to":"awaiting-human"`))).toBe(true);
      expect(lines.some((l) => l.startsWith("info step ended") && l.includes(`"step":"implement"`) && l.includes(`"model":`))).toBe(true);
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);

  it("resumes a run that a shut-down daemon left interrupted mid-implement", async () => {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const first = new FakeRunner(
      (input) =>
        new Promise<SessionResult>((resolve) => {
          markStarted();
          input.signal!.addEventListener("abort", () =>
            resolve({ ...okResult, exitSubtype: "factory_aborted", isError: true, error: "aborted" }),
          );
        }),
    );
    const daemon1 = await startTestDaemon({ home, webPort: 0, version: "test", log: silentLogger, runner: first });
    await approvePlan(daemon1);
    await started;
    await daemon1.shutdown();

    const second = new FakeRunner();
    const daemon2 = await startTestDaemon({ home, webPort: 0, version: "test", log: silentLogger, runner: second });
    try {
      await waitFor(() => daemon2.store.listRuns({}).some((r) => r.state === "awaiting-human"));
      const runId = daemon2.store.listRuns({})[0]!.id;
      const implement = daemon2.store.listSteps(runId).filter((s) => s.role === "implement");
      expect(implement.map((s) => s.state)).toEqual(["interrupted", "done"]);
      expect(second.inputs).toHaveLength(1);
    } finally {
      await daemon2.shutdown();
    }
  }, TEST_TIMEOUT_MS);

  it("refuses a reply that arrives while the daemon is shutting down", async () => {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    const runner = new FakeRunner();
    const daemon = await startTestDaemon({ home, webPort: 0, version: "test", log: silentLogger, runner });
    let shutdown: Promise<void> | undefined;
    try {
      await approvePlan(daemon);
      await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-human"));
      const runId = daemon.store.listRuns({})[0]!.id;
      const implement = daemon.store.listSteps(runId).find((s) => s.role === "implement")!;
      daemon.store.updateStep(implement.id, { state: "asked" });
      daemon.store.addQuestion({ runId, stepId: implement.id, question: "Which?" });

      shutdown = daemon.shutdown();
      const err = await daemon.engine.reply(runId, "A").then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ReplyError);
      expect((err as ReplyError).code).toBe(REPLY_ERROR_CODE.stopping);
      expect(daemon.store.getRun(runId)!.state).toBe("awaiting-human");
      expect(daemon.store.openQuestions(runId)).toHaveLength(1);
      expect(runner.inputs).toHaveLength(1);
    } finally {
      await (shutdown ?? daemon.shutdown());
    }
  }, TEST_TIMEOUT_MS);

  it("approves the plan when the operator moves the task to the active status by hand, then claims and implements", async () => {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    const runner = new FakeRunner();
    const daemon = await startTestDaemon({ home, webPort: 0, version: "test", log: silentLogger, runner });
    try {
      await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-plan"));
      const runId = daemon.store.listRuns({})[0]!.id;
      const env = { ...process.env, BACKLOG_CWD: projectDir, ASDF_NODEJS_VERSION: NODE_VERSION };
      await editTaskStatusWithRetry(env, "In Progress");
      await waitFor(() => daemon.store.getRun(runId)!.state === "awaiting-human");
      expect(daemon.store.listDecisions(runId)).toMatchObject([{ kind: "approve-plan", comment: "plan approved by backlog" }]);
      expect(daemon.store.listSteps(runId).map((s) => s.role)).toEqual(
        expect.arrayContaining(["plan", "claim", "base-sync", "implement"]),
      );
      expect(runner.inputs).toHaveLength(1);
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);
});

/** A runner for the human-decision flows: the implement and fix sessions commit a file, each plan names its version. */
class ScriptedRunner implements SessionRunner {
  /** Set once factoryd is up; sessions record their session id on their step as the real runner does. */
  store: { recordSessionMetrics: (stepId: number, metrics: { sessionId: string }) => void } | undefined;
  planInputs: SessionRunInput[] = [];
  inputs: SessionRunInput[] = [];
  fixInputs: SessionRunInput[] = [];
  /** Replaces the implement session when set. */
  implement: ((input: SessionRunInput) => Promise<SessionResult>) | undefined;
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    const result = await this.session(input);
    if (result.sessionId) this.store?.recordSessionMetrics(input.stepId, { sessionId: result.sessionId });
    return result as SessionResult<T>;
  }
  private async session<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    if (input.step === "verify") {
      await submitVerifyReport(input as SessionRunInput);
      return verifyResult as SessionResult<T>;
    }
    if (input.step === "review") return reviewResult as SessionResult<T>;
    if (input.step === "plan") {
      this.planInputs.push(input as SessionRunInput);
      const version = this.planInputs.length;
      const value = { ...(planResult.output as { value: object }).value, implementationPlan: `1. plan version ${version}` };
      return { ...planResult, output: { ok: true, value } } as SessionResult<T>;
    }
    if (input.step === "fix") {
      this.fixInputs.push(input as SessionRunInput);
      await commitFile(input.cwd, `fix-${this.fixInputs.length}.txt`);
      return {
        ...okResult,
        sessionId: "sess-fix",
        output: { ok: true, value: { changed: "fixed", verified: "checked", left: "", evidence: "none", verdicts: [] } },
      } as SessionResult<T>;
    }
    this.inputs.push(input as SessionRunInput);
    if (this.implement) return (await this.implement(input as SessionRunInput)) as SessionResult<T>;
    await commitFile(input.cwd, "feature.txt");
    return okResult as SessionResult<T>;
  }
}

async function commitFile(cwd: string, name: string): Promise<void> {
  await writeFile(path.join(cwd, name), `${name}\n`);
  await git(cwd, "add", name);
  await git(cwd, "commit", "-q", "-m", `add ${name}`);
}

describe("human decisions through the HTTP API on a scratch repo", () => {
  type Daemon = Awaited<ReturnType<typeof startFactoryd>>;
  const post = async (daemon: Daemon, apiPath: string, body?: unknown) => {
    const endpoint = await findFactorydEndpoint(daemon.home, async () => true);
    const res = await callFactoryd(endpoint, "POST", apiPath, body === undefined ? {} : { body });
    return { status: res.status, json: (await res.json()) as any };
  };
  const detail = async (daemon: Daemon, runId: number) => {
    const endpoint = await findFactorydEndpoint(daemon.home, async () => true);
    return (await (await callFactoryd(endpoint, "GET", `/api/runs/${runId}`)).json()) as any;
  };
  const stateIs = (daemon: Daemon, runId: number, state: string) => () => daemon.store.getRun(runId)!.state === state;

  async function start(runner: SessionRunner): Promise<{ daemon: Daemon; runId: number }> {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    const daemon = await startTestDaemon({ home, webPort: 0, version: "test", log: silentLogger, runner });
    if (runner instanceof ScriptedRunner) runner.store = daemon.store;
    await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-plan"));
    return { daemon, runId: daemon.store.listRuns({})[0]!.id };
  }

  it("revises the plan, approves it, sends the work back for a fix round, then approves and merges", async () => {
    const runner = new ScriptedRunner();
    const { daemon, runId } = await start(runner);
    try {
      // Plan send back: the plan step reruns with the comment and parks again.
      const sentBackPlan = await post(daemon, `/api/runs/${runId}/send-back`, { text: "Add a second step", actor: "web" });
      expect(sentBackPlan.status).toBe(200);
      await waitFor(stateIs(daemon, runId, "awaiting-plan"));
      expect(runner.planInputs).toHaveLength(2);
      expect(runner.planInputs[1]!.prompt).toContain("Add a second step");
      const revised = await detail(daemon, runId);
      expect(revised.plan).toMatchObject({ version: 2, implementationPlan: "1. plan version 2" });
      expect(revised.plan.versions.map((v: any) => [v.version, v.comment])).toEqual([[1, null], [2, "Add a second step"]]);
      expect(revised.run.round).toBe(1);

      expect((await post(daemon, `/api/runs/${runId}/approve-plan`)).status).toBe(200);
      await waitFor(stateIs(daemon, runId, "awaiting-human"));

      // Review send back: a human fix round resumes the implement session with the comment.
      const sentBack = await post(daemon, `/api/runs/${runId}/send-back`, { text: "Rename feature.txt", actor: "cli" });
      expect(sentBack.status).toBe(200);
      await waitFor(() => daemon.store.getRun(runId)!.round === 2 && daemon.store.getRun(runId)!.state === "awaiting-human");
      expect(runner.fixInputs).toHaveLength(1);
      expect(runner.fixInputs[0]!.prompt).toContain("Rename feature.txt");
      expect(runner.fixInputs[0]!.resumeSessionId).toBe("sess-fake");

      const afterFix = await detail(daemon, runId);
      expect(afterFix.decisions.map((d: any) => [d.kind, d.comment])).toEqual([
        ["send_back", "Add a second step"],
        ["approve-plan", "plan approved by web"],
        ["send_back", "Rename feature.txt"],
      ]);
      for (const d of afterFix.decisions) {
        expect(d.at).toBeGreaterThan(0);
        expect(d.waitedMs).toBeGreaterThanOrEqual(0);
      }

      // Approve: the run merges and the task closes.
      expect((await post(daemon, `/api/runs/${runId}/approve`)).status).toBe(200);
      await waitFor(stateIs(daemon, runId, "done"));
      const files = (await git(projectDir, "ls-files")).stdout;
      expect(files).toContain("feature.txt");
      expect(files).toContain("fix-1.txt");
      expect(daemon.store.listDecisions(runId).map((d) => d.kind)).toEqual(["send_back", "approve-plan", "send_back", "approve"]);
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);

  it("aborts a run with a live implement session: the session stops and the run is aborted", async () => {
    const runner = new ScriptedRunner();
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    runner.implement = (input) =>
      new Promise<SessionResult>((resolve) => {
        markStarted();
        input.signal!.addEventListener("abort", () => resolve({ ...okResult, exitSubtype: "factory_aborted", isError: true, error: "aborted" }));
      });
    const { daemon, runId } = await start(runner);
    try {
      await post(daemon, `/api/runs/${runId}/approve-plan`);
      await started;
      expect(daemon.store.getRun(runId)!.state).toBe("implement");

      const aborted = await post(daemon, `/api/runs/${runId}/abort`);
      expect(aborted.status).toBe(200);
      expect(aborted.json.run.state).toBe("aborted");
      expect(runner.inputs[0]!.signal!.aborted).toBe(true);
      expect(daemon.store.listSteps(runId).find((s) => s.role === "implement")!.state).toBe("interrupted");
      expect(aborted.json.decisions.at(-1)).toMatchObject({ kind: "abort", comment: "aborted by web", waitedMs: null });
      expect(daemon.store.getOpenRun(daemon.store.getRun(runId)!.projectId, "TASK-1")).toBeUndefined();
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);

  it("resumes the asking session for a reply from the HTTP route and from the `factory reply` command, both through RunEngine.reply", async () => {
    const runner = new ScriptedRunner();
    // The implement session asks a question on each of its first two runs, as the agent does through the ask_operator tool.
    const questions = ["Which name?", "And the folder?"];
    runner.implement = async (input) => {
      const question = questions.shift();
      if (question === undefined) return okResult;
      const server = input.mcpServers?.[OPERATOR_QUESTION_SERVER] as unknown as {
        instance: { _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }> };
      };
      await server.instance._registeredTools[OPERATOR_QUESTION_TOOL]!.handler({ question }, {});
      return okResult;
    };
    const { daemon, runId } = await start(runner);
    const reply = vi.spyOn(daemon.engine, "reply");
    try {
      await post(daemon, `/api/runs/${runId}/approve-plan`);
      await waitFor(() => daemon.store.openQuestions(runId).length === 1 && stateIs(daemon, runId, "awaiting-human")());
      expect((await post(daemon, `/api/runs/${runId}/reply`, { text: "Use alpha" })).status).toBe(200);
      await waitFor(() => runner.inputs.length === 2 && daemon.store.openQuestions(runId).length === 1 && stateIs(daemon, runId, "awaiting-human")());
      expect(reply).toHaveBeenLastCalledWith(runId, "Use alpha");
      expect(runner.inputs[1]!.resumeSessionId).toBe("sess-fake");
      expect(runner.inputs[1]!.prompt).toContain("Use alpha");

      const line = await runReplyCommand({ home: daemon.home, args: [String(runId), "Use", "src"], isLive: async () => true });
      expect(line).toContain(`replied to run ${runId}`);
      await waitFor(() => runner.inputs.length === 3 && stateIs(daemon, runId, "awaiting-human")());
      expect(reply).toHaveBeenLastCalledWith(runId, "Use src");
      expect(reply).toHaveBeenCalledTimes(2);
      expect(runner.inputs[2]!.resumeSessionId).toBe("sess-fake");
      expect(runner.inputs[2]!.prompt).toContain("Use src");
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);

  describe("waitFor on a run that cannot reach the awaited state", () => {
    const IMPLEMENT_ERROR = "implement exploded on purpose";
    const FAST_FAIL_MS = 5_000;
    const failingImplement = async (): Promise<SessionResult> => ({ ...okResult, exitSubtype: "error_during_execution", isError: true, error: IMPLEMENT_ERROR });

    it("fails within seconds, naming the run, its state and the reason, when the run blocks", async () => {
      const runner = new ScriptedRunner();
      // Measure dead-end detection from the injected failure. Claim, backlog writes
      // and worktree sync before Implement cannot be observed as a blocked run.
      let failedAt: number | undefined;
      runner.implement = async () => {
        failedAt = Date.now();
        return failingImplement();
      };
      const { daemon, runId } = await start(runner);
      try {
        await post(daemon, `/api/runs/${runId}/approve-plan`);
        const error = await waitFor(stateIs(daemon, runId, "awaiting-human")).then(
          () => undefined,
          (e: Error) => e,
        );
        expect(error).toBeDefined();
        expect(failedAt).toBeDefined();
        expect(Date.now() - failedAt!).toBeLessThan(FAST_FAIL_MS);
        expect(error!.message).toContain(`run ${runId}`);
        expect(error!.message).toContain("blocked");
        expect(error!.message).toContain(IMPLEMENT_ERROR);
      } finally {
        await daemon.shutdown();
      }
    }, TEST_TIMEOUT_MS);

    it("fails within seconds, naming the run, aborted and the abort reason, when the run is aborted", async () => {
      const runner = new ScriptedRunner();
      let markStarted: () => void = () => {};
      const started = new Promise<void>((resolve) => (markStarted = resolve));
      runner.implement = (input) =>
        new Promise<SessionResult>((resolve) => {
          markStarted();
          input.signal!.addEventListener("abort", () => resolve({ ...okResult, exitSubtype: "factory_aborted", isError: true, error: "aborted" }));
        });
      const { daemon, runId } = await start(runner);
      try {
        await post(daemon, `/api/runs/${runId}/approve-plan`);
        await started;
        const waiting = waitFor(stateIs(daemon, runId, "awaiting-human")).then(
          () => undefined,
          (e: Error) => e,
        );
        const startedAt = Date.now();
        await post(daemon, `/api/runs/${runId}/abort`);
        const error = await waiting;
        expect(error).toBeDefined();
        expect(Date.now() - startedAt).toBeLessThan(FAST_FAIL_MS);
        expect(error!.message).toContain(`run ${runId}`);
        expect(error!.message).toContain("aborted");
        expect(error!.message).toContain("aborted by web");
      } finally {
        await daemon.shutdown();
      }
    }, TEST_TIMEOUT_MS);

    it("lets a test that expects the abort wait for it", async () => {
      const { daemon, runId } = await start(new ScriptedRunner());
      try {
        await post(daemon, `/api/runs/${runId}/abort`);
        await waitFor(stateIs(daemon, runId, "aborted"), { allowStates: [RUN_STATE.aborted] });
        expect(daemon.store.getRun(runId)!.state).toBe("aborted");
      } finally {
        await daemon.shutdown();
      }
    }, TEST_TIMEOUT_MS);

    it("lets a test that expects the block wait for it", async () => {
      const runner = new ScriptedRunner();
      runner.implement = failingImplement;
      const { daemon, runId } = await start(runner);
      try {
        await post(daemon, `/api/runs/${runId}/approve-plan`);
        await waitFor(stateIs(daemon, runId, "blocked"), { allowStates: [RUN_STATE.blocked] });
        expect(daemon.store.getRun(runId)!.outcome).toContain(IMPLEMENT_ERROR);
      } finally {
        await daemon.shutdown();
      }
    }, TEST_TIMEOUT_MS);
  });

  it("refuses a send back with an empty comment and one that arrives for a run in another state", async () => {
    const { daemon, runId } = await start(new ScriptedRunner());
    try {
      expect((await post(daemon, `/api/runs/${runId}/send-back`, { text: "  " })).json.error.code).toBe("empty-comment");
      expect((await post(daemon, `/api/runs/${runId}/send-back`, {})).status).toBe(400);
      expect((await post(daemon, `/api/runs/9999/send-back`, { text: "x" })).status).toBe(404);
      await post(daemon, `/api/runs/${runId}/approve-plan`);
      await waitFor(stateIs(daemon, runId, "awaiting-human"));
      await post(daemon, `/api/runs/${runId}/approve`);
      const late = await post(daemon, `/api/runs/${runId}/send-back`, { text: "too late" });
      expect(late.status).toBe(409);
      expect(late.json.error.code).toBe("not-sendable");
    } finally {
      await daemon.shutdown();
    }
  }, TEST_TIMEOUT_MS);
});
