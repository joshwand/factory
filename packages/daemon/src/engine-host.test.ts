import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  REPLY_ERROR_CODE,
  ReplyError,
  type SessionResult,
  type SessionRunInput,
  type SessionRunner,
  resolveBacklogExecutable,
} from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFactoryd } from "./factoryd.js";
import { silentLogger, type Logger } from "./logger.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

const run = promisify(execFile);
const NODE_VERSION = "25.2.1";
const STATUSES = ["To Do", "In Progress", "In Review", "Done"];
const FACTORY_YML = `statusMap: { ready: "To Do", active: "In Progress", review: "In Review", done: "Done" }\n`;
const WAIT_MS = 30_000;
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
  output: { ok: true, value: { writeUp: "verified", criteria: [], checks: [] } },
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

class FakeRunner implements SessionRunner {
  /** Inputs of implement sessions; verify and review sessions answer with canned results and are not recorded. */
  inputs: SessionRunInput[] = [];
  constructor(private readonly behavior: (input: SessionRunInput) => Promise<SessionResult> = async () => okResult) {}
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    if (input.step === "verify") return verifyResult as SessionResult<T>;
    if (input.step === "review") return reviewResult as SessionResult<T>;
    if (input.step === "plan") return planResult as SessionResult<T>;
    this.inputs.push(input as SessionRunInput);
    return (await this.behavior(input as SessionRunInput)) as SessionResult<T>;
  }
}

async function waitFor(check: () => boolean, timeoutMs = WAIT_MS): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 50));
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
  await removeDir(home);
  await removeDir(projectDir);
});

describe("factoryd run engine", () => {
  it("processes a run queued by the watcher to awaiting-human", async () => {
    await makeProject(projectDir);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${projectDir}\n`);
    const runner = new FakeRunner();
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, runner });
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
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log, runner: new FakeRunner() });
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
    const daemon1 = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, runner: first });
    await approvePlan(daemon1);
    await started;
    await daemon1.shutdown();

    const second = new FakeRunner();
    const daemon2 = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, runner: second });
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
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, runner });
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
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, runner });
    try {
      await waitFor(() => daemon.store.listRuns({}).some((r) => r.state === "awaiting-plan"));
      const runId = daemon.store.listRuns({})[0]!.id;
      const env = { ...process.env, BACKLOG_CWD: projectDir, ASDF_NODEJS_VERSION: NODE_VERSION };
      await run(resolveBacklogExecutable(), ["task", "edit", "TASK-1", "-s", "In Progress"], { cwd: projectDir, env });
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
