import { execFile } from "node:child_process";
import { appendFile, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KeyedMutex } from "../util/keyed-mutex.js";
import { BacklogAdapter, DOD_COMMIT_SUBJECT } from "./adapter.js";
import { BacklogCommandError } from "./errors.js";
import { backlogEnv, type ExecFn, resolveBacklogExecutable } from "./exec.js";
import { runPlanEndMarker, runPlanHeading } from "./plan.js";
import { InMemoryWriteQueue } from "./queue.js";

const runSection = (runId: number, body: string): string => `${runPlanHeading(runId)}\n\n${body}\n\n${runPlanEndMarker(runId)}`;

const run = promisify(execFile);
const BASE = "main";
const executable = resolveBacklogExecutable();

let repo: string;

async function sh(file: string, args: string[]): Promise<string> {
  const { stdout } = await run(file, args, { cwd: repo, env: { ...process.env, ...backlogEnv(repo) } });
  return stdout;
}

const gitRun = (args: string[]) =>
  sh("git", ["-c", "user.email=test@example.com", "-c", "user.name=test", ...args]);

async function createTask(title: string): Promise<string> {
  const out = await sh(executable, ["task", "create", title]);
  const match = /Created task (\S+)/.exec(out);
  if (!match?.[1]) throw new Error(`could not parse created task id from: ${out}`);
  return match[1];
}

function newAdapter(overrides: Partial<ConstructorParameters<typeof BacklogAdapter>[0]> = {}) {
  return new BacklogAdapter({
    projectPath: repo,
    baseBranch: BASE,
    mutex: new KeyedMutex(),
    backlogExecutable: executable,
    ...overrides,
  });
}

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), "factory-backlog-"));
  await gitRun(["init", "-q", "-b", BASE]);
  await gitRun(["commit", "-q", "--allow-empty", "-m", "initial"]);
  await sh(executable, ["init", "--defaults", "--agent-instructions", "none", "--auto-open-browser", "false", "demo"]);
  await gitRun(["add", "-A"]);
  await gitRun(["commit", "-q", "--allow-empty", "-m", "backlog init"]);
}, 60_000);

afterAll(async () => {
  if (repo) await rm(repo, { recursive: true, force: true });
});

describe("backlog adapter against the real CLI", () => {
  it("reads task lists with filters and single tasks", async () => {
    const adapter = newAdapter();
    const id = await createTask("Read me");
    const all = await adapter.listTasks();
    expect(all.find((t) => t.id === id)).toMatchObject({ title: "Read me", status: "To Do", assignees: [] });
    expect(await adapter.listTasks({ status: ["Done"] })).toEqual([]);
    const unassigned = await adapter.listTasks({ unassigned: true });
    expect(unassigned.map((t) => t.id)).toContain(id);
    const task = await adapter.getTask(id);
    expect(task).toMatchObject({ id, title: "Read me", comments: [], implementationNotes: null });
    expect(task.path).toContain("Read-me");
  });

  it("creates an unassigned task that depends on another, with the description and special characters intact", async () => {
    const adapter = newAdapter();
    const parent = await createTask("Parent of a follow-up");
    const title = `Check after merge: it's "quoted" & $HOME`;
    const { id } = await adapter.createTask({ title, description: "first line\nsecond line", dependsOn: [parent] });
    const task = await adapter.getTask(id);
    expect(task).toMatchObject({ id, title, status: "To Do", assignees: [], dependencies: [parent] });
    expect(task.description).toContain("second line");
    expect((await adapter.getTask(parent)).dependencies).toEqual([]);
  });

  it("applies each write kind", async () => {
    const adapter = newAdapter();
    const id = await createTask("Write me");
    expect(await adapter.setStatus(id, "In Progress")).toEqual({ status: "applied" });
    await adapter.setAssignees(id, ["@a", "@b"]);
    await adapter.addComment(id, "first comment", "@factory");
    await adapter.appendNotes(id, "note one");
    await adapter.appendNotes(id, "note two");
    await adapter.setFinalSummary(id, "all done");
    await adapter.setPlan(id, "1. first check\n2. second check");
    await adapter.setPlan(id, "1. replaced plan");
    const task = await adapter.getTask(id);
    expect(task.status).toBe("In Progress");
    expect(task.assignees).toEqual(["@a", "@b"]);
    expect(task.comments).toMatchObject([{ body: "first comment", author: "@factory" }]);
    expect(task.implementationNotes).toBe("note one\n\nnote two");
    expect(task.finalSummary).toBe("all done");
    expect(task.implementationPlan).toBe("1. replaced plan");

    await adapter.setAssignees(id, ["@c"]);
    expect((await adapter.getTask(id)).assignees).toEqual(["@c"]);
    await adapter.setAssignees(id, []);
    expect((await adapter.getTask(id)).assignees).toEqual([]);
  });

  it("adds, removes and amends acceptance criteria with the real CLI, keeps order and checks, commits on main and a replay changes nothing", async () => {
    const adapter = newAdapter();
    const texts = async (id: string) => (await adapter.getTask(id)).acceptanceCriteria.map((c) => c.text);
    const none = { remove: [], amend: [], add: [] };
    const headSubject = async () => (await gitRun(["log", "-1", "--format=%s"])).trim();
    const treeDirty = async () => (await gitRun(["status", "--porcelain"])).trim();
    await gitRun(["add", "-A"]);
    await gitRun(["commit", "-q", "--allow-empty", "-m", "before criteria"]);

    const bare = await createTask("No criteria yet");
    await adapter.editCriteria(bare, { ...none, add: ["first", "second"] });
    expect(await texts(bare)).toEqual(["first", "second"]);
    expect(await headSubject()).toBe(`factory: update acceptance criteria of ${bare}`);
    expect(await gitRun(["ls-files", "backlog"])).toContain("No-criteria-yet");

    const id = await createTask("Has criteria");
    await adapter.editCriteria(id, { ...none, add: ["vague", "keep me", "also vague", "keep me too"] });
    await sh(executable, ["task", "edit", id, "--check-ac", "2"]);
    await adapter.editCriteria(id, { ...none, add: ["keep me too"] });

    const change = {
      remove: [{ number: 1, text: "vague" }],
      amend: [{ number: 3, text: "also vague", newText: "precise" }],
      add: ["brand new"],
    };
    await adapter.editCriteria(id, change);
    const after = (await adapter.getTask(id)).acceptanceCriteria.map((c) => [c.text, c.checked]);
    expect(after).toEqual([["keep me", true], ["precise", false], ["keep me too", false], ["brand new", false]]);
    expect(await treeDirty()).toBe("");
    expect(await headSubject()).toBe(`factory: update acceptance criteria of ${id}`);
    const commits = await gitRun(["rev-list", "--count", "HEAD"]);

    await adapter.editCriteria(id, change);
    expect(await texts(id)).toEqual(["keep me", "precise", "keep me too", "brand new"]);
    expect(await gitRun(["rev-list", "--count", "HEAD"])).toBe(commits);

    await adapter.editCriteria(id, { remove: [{ number: 1, text: "vague" }], amend: [], add: [] });
    expect(await texts(id)).toEqual(["keep me", "precise", "keep me too", "brand new"]);
  });

  it("surfaces a non-lock failure as a typed error with exit code and output", async () => {
    const adapter = newAdapter();
    const id = await createTask("Bad status");
    const error = await adapter.setStatus(id, "Bogus").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BacklogCommandError);
    const failure = error as BacklogCommandError;
    expect(failure.exitCode).toBe(1);
    expect(failure.args).toEqual(["task", "edit", id, "--status", "Bogus"]);
    expect(`${failure.stderr}${failure.stdout}`).toContain("Invalid status");
  });

  // Whether any collision occurs depends on timing, so this test asserts only that
  // every concurrent write lands; the retry logic itself is covered by the fake-exec
  // tests in adapter.test.ts.
  it("lands every write from concurrent writers on one task", async () => {
    const id = await createTask("Contended");
    const retries: string[] = [];
    // Separate mutexes so the writers genuinely overlap, as separate processes would.
    const writers = Array.from({ length: 6 }, (_, i) => ({
      i,
      adapter: newAdapter({
        mutex: new KeyedMutex(),
        onLockRetry: (info) => retries.push(info.stderr || "retry"),
        retry: { initialDelayMs: 20, maxDelayMs: 200, maxAttempts: 40 },
      }),
    }));
    await Promise.all(writers.map(({ i, adapter }) => adapter.appendNotes(id, `writer-${i}`)));
    const notes = (await newAdapter().getTask(id)).implementationNotes ?? "";
    for (const { i } of writers) expect(notes).toContain(`writer-${i}`);
  }, 60_000);

  it("holds writes while the checkout is off base and flushes them in order", async () => {
    const queue = new InMemoryWriteQueue();
    const adapter = newAdapter({ queue });
    const id = await createTask("Held");

    await gitRun(["checkout", "-q", "-b", "feature/x"]);
    try {
      const first = await adapter.setStatus(id, "In Progress");
      const second = await adapter.appendNotes(id, "held note");
      expect(first).toMatchObject({ status: "held", branch: "feature/x" });
      expect(second.status).toBe("held");
      expect((await queue.list()).map((h) => h.op.kind)).toEqual(["set-status", "append-notes"]);
      expect(await adapter.flushHeld()).toEqual({ flushed: 0, remaining: 2 });
    } finally {
      await gitRun(["checkout", "-q", BASE]);
    }

    const untouched = await adapter.getTask(id);
    expect(untouched.status).toBe("To Do");
    expect(untouched.implementationNotes).toBeNull();

    expect(await adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    const after = await adapter.getTask(id);
    expect(after.status).toBe("In Progress");
    expect(after.implementationNotes).toBe("held note");
    expect(await queue.list()).toEqual([]);
  }, 60_000);

  it("holds a plan write while the checkout is off base and replays it in order", async () => {
    const queue = new InMemoryWriteQueue();
    const adapter = newAdapter({ queue });
    const id = await createTask("Held plan");

    await gitRun(["checkout", "-q", "-b", "feature/plan"]);
    try {
      await adapter.setPlan(id, "first plan");
      await adapter.appendNotes(id, "after plan");
      await adapter.setPlan(id, "second plan");
      expect((await queue.list()).map((h) => h.op.kind)).toEqual(["set-plan", "append-notes", "set-plan"]);
    } finally {
      await gitRun(["checkout", "-q", BASE]);
    }
    expect((await adapter.getTask(id)).implementationPlan ?? null).toBeNull();

    expect(await adapter.flushHeld()).toEqual({ flushed: 3, remaining: 0 });
    const after = await adapter.getTask(id);
    expect(after.implementationPlan).toBe("second plan");
    expect(after.implementationNotes).toBe("after plan");
  }, 60_000);

  it("merges held plan writes for different runs at replay, keeping an operator edit made while they were held", async () => {
    const queue = new InMemoryWriteQueue();
    const adapter = newAdapter({ queue });
    const id = await createTask("Held merge");

    await gitRun(["checkout", "-q", "-b", "feature/merge"]);
    try {
      await adapter.mergePlan(id, 1, "plan for run 1");
      await sh(executable, ["task", "edit", id, "--plan", "Operator edit"]);
      await adapter.mergePlan(id, 2, "plan for run 2");
      expect((await queue.list()).map((h) => h.op.kind)).toEqual(["merge-plan", "merge-plan"]);
    } finally {
      await gitRun(["checkout", "-q", BASE]);
    }

    expect(await adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    expect((await adapter.getTask(id)).implementationPlan).toBe(
      `Operator edit\n\n${runSection(1, "plan for run 1")}\n\n${runSection(2, "plan for run 2")}`,
    );

    await adapter.mergePlan(id, 1, "rewritten plan for run 1");
    expect((await adapter.getTask(id)).implementationPlan).toBe(
      `Operator edit\n\n${runSection(1, "rewritten plan for run 1")}\n\n${runSection(2, "plan for run 2")}`,
    );
  }, 60_000);

  it("keeps the end marker through a plan edit and a later notes append, and replaces only its own section", async () => {
    const adapter = newAdapter();
    const id = await createTask("Marker survives");
    await adapter.mergePlan(id, 1, "```bash\n# run the unit tests\npnpm test\n```");
    await adapter.appendNotes(id, "a note after the plan");
    await adapter.mergePlan(id, 2, "plan for run 2");
    const stored = (await adapter.getTask(id)).implementationPlan ?? "";
    expect(stored).toContain(runPlanEndMarker(1));
    expect(stored).toContain(runPlanEndMarker(2));

    await sh(executable, ["task", "edit", id, "--plan", `${stored}\n\noperator text after`]);
    await adapter.mergePlan(id, 1, "second plan for run 1");
    expect((await adapter.getTask(id)).implementationPlan).toBe(
      `${runSection(1, "second plan for run 1")}\n\n${runSection(2, "plan for run 2")}\n\noperator text after`,
    );
  }, 60_000);

  it("serializes through the realpath of the checkout, so a symlinked path shares the lock", async () => {
    const link = `${repo}-link`;
    await symlink(repo, link);
    try {
      const mutex = new KeyedMutex();
      let active = 0;
      let maxActive = 0;
      const exec: ExecFn = async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 30));
        active--;
        return { exitCode: 0, stdout: "main\n", stderr: "" };
      };
      const make = (projectPath: string) =>
        new BacklogAdapter({ projectPath, baseBranch: BASE, mutex, exec, backlogExecutable: "backlog" });
      await Promise.all([make(repo).setStatus("TASK-1", "Done"), make(link).setStatus("TASK-1", "Done")]);
      expect(maxActive).toBe(1);
    } finally {
      await rm(link, { force: true });
    }
  });
});

describe("definition of done edits against the real CLI", () => {
  let dodRepo: string;
  const DEFAULTS = ["def one", "def two", "def three"];
  const inRepo = async (file: string, args: string[]): Promise<string> => {
    const { stdout } = await run(file, args, { cwd: dodRepo, env: { ...process.env, ...backlogEnv(dodRepo) } });
    return stdout;
  };
  const git = (args: string[]) => inRepo("git", ["-c", "user.email=test@example.com", "-c", "user.name=test", ...args]);
  const create = async (title: string): Promise<string> => {
    const match = /Created task (\S+)/.exec(await inRepo(executable, ["task", "create", title]));
    if (!match?.[1]) throw new Error("could not parse created task id");
    return match[1];
  };
  const items = async (adapter: BacklogAdapter, id: string) =>
    (await adapter.getTask(id)).definitionOfDone.map((i) => `${i.checked ? "x" : " "} ${i.text}`);

  beforeAll(async () => {
    dodRepo = await mkdtemp(join(tmpdir(), "factory-backlog-dod-"));
    await git(["init", "-q", "-b", BASE]);
    await git(["commit", "-q", "--allow-empty", "-m", "initial"]);
    await inRepo(executable, ["init", "--defaults", "--agent-instructions", "none", "--auto-open-browser", "false", "demo"]);
    // Fixture only: the adapter never edits the config.
    await appendFile(join(dodRepo, "backlog", "config.yml"), `definition_of_done:\n${DEFAULTS.map((d) => `  - "${d}"`).join("\n")}\n`);
    await git(["add", "-A"]);
    await git(["commit", "-q", "-m", "backlog init"]);
  }, 60_000);

  afterAll(async () => {
    if (dodRepo) await rm(dodRepo, { recursive: true, force: true });
  });

  it("adds and removes items of one task, keeps other checks, and leaves the config and a sibling task alone", async () => {
    const adapter = newAdapter({ projectPath: dodRepo });
    const a = await create("Task A");
    const b = await create("Task B");
    await git(["add", "-A"]);
    await git(["commit", "-q", "-m", "tasks"]);
    expect(await items(adapter, a)).toEqual(DEFAULTS.map((d) => `  ${d}`));
    await adapter.checkItems(a, { ac: [], dod: [2] });
    await git(["add", "-A"]);
    await git(["commit", "-q", "-m", "check"]);
    const bBefore = await items(adapter, b);
    const configBefore = await readFile(join(dodRepo, "backlog", "config.yml"), "utf8");

    expect(await adapter.editDefinitionOfDone(a, { remove: [{ number: 1, text: "def one" }], add: ["extra"] })).toEqual({ status: "applied" });
    expect(await items(adapter, a)).toEqual(["x def two", "  def three", "  extra"]);
    expect(await items(adapter, b)).toEqual(bBefore);
    expect(await readFile(join(dodRepo, "backlog", "config.yml"), "utf8")).toBe(configBefore);
    expect(await git(["status", "--porcelain"])).toBe("");
    expect((await git(["log", "-1", "--format=%s"])).trim()).toBe(`${DOD_COMMIT_SUBJECT} ${a}`);
    const commits = (await git(["rev-list", "--count", "HEAD"])).trim();

    // A replay, and a removal whose text does not match, change nothing and commit nothing.
    await adapter.editDefinitionOfDone(a, { remove: [{ number: 1, text: "def one" }], add: ["extra"] });
    await adapter.editDefinitionOfDone(a, { remove: [{ number: 1, text: "wrong" }], add: [] });
    expect(await items(adapter, a)).toEqual(["x def two", "  def three", "  extra"]);
    expect((await git(["rev-list", "--count", "HEAD"])).trim()).toBe(commits);

    await adapter.editDefinitionOfDone(a, {
      remove: [{ number: 1, text: "def two" }, { number: 2, text: "def three" }, { number: 3, text: "extra" }],
      add: [],
    });
    expect(await items(adapter, a)).toEqual([]);
    expect(await items(adapter, b)).toEqual(bBefore);
    expect(await readFile(join(dodRepo, "backlog", "config.yml"), "utf8")).toBe(configBefore);
    expect(await git(["status", "--porcelain"])).toBe("");
  }, 120_000);

  it("holds the write while the checkout is off base and applies it after the checkout returns", async () => {
    const queue = new InMemoryWriteQueue();
    const adapter = newAdapter({ projectPath: dodRepo, queue });
    const id = await create("Held DoD");
    await git(["add", "-A"]);
    await git(["commit", "-q", "-m", "held task"]);
    await git(["checkout", "-q", "-b", "feature/dod"]);
    try {
      expect(await adapter.editDefinitionOfDone(id, { remove: [], add: ["held item"] })).toMatchObject({ status: "held" });
    } finally {
      await git(["checkout", "-q", BASE]);
    }
    expect(await adapter.flushHeld()).toEqual({ flushed: 1, remaining: 0 });
    expect(await items(adapter, id)).toContain("  held item");
    expect((await git(["log", "-1", "--format=%s"])).trim()).toBe(`${DOD_COMMIT_SUBJECT} ${id}`);
  }, 60_000);
});
