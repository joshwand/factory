import { tmpdir } from "node:os";
import { realpathSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BacklogAdapter, DOD_COMMIT_SUBJECT, LOCK_COLLISION_MESSAGE } from "./adapter.js";
import { BacklogCheckoutError, BacklogCommandError, BacklogLockError, BacklogParseError } from "./errors.js";
import { resolveBacklogExecutable, type ExecFn, type ExecResult } from "./exec.js";
import { InMemoryWriteQueue, flushWriteQueue } from "./queue.js";
import { KeyedMutex } from "../util/keyed-mutex.js";

/** A real directory, since the adapter resolves its realpath for the mutex key. */
const PROJECT = realpathSync(tmpdir());

const lockFailure: ExecResult = {
  exitCode: 1,
  stdout: "",
  stderr: `Edit failed: TASK-1 ${LOCK_COLLISION_MESSAGE}; retry if appropriate.`,
};
const ok: ExecResult = { exitCode: 0, stdout: "Updated task TASK-1", stderr: "" };
const onBase: ExecResult = { exitCode: 0, stdout: "main\n", stderr: "" };

function scripted(edits: ExecResult[], branch: ExecResult = onBase) {
  const calls: { file: string; args: readonly string[]; env?: Record<string, string>; cwd?: string }[] = [];
  const exec: ExecFn = async (file, args, options) => {
    calls.push({ file, args, ...options });
    if (file === "git") return branch;
    return edits.shift() ?? ok;
  };
  const sleeps: number[] = [];
  const adapter = new BacklogAdapter({
    projectPath: PROJECT,
    baseBranch: "main",
    exec,
    mutex: new KeyedMutex(),
    backlogExecutable: "backlog",
    sleep: async (ms) => void sleeps.push(ms),
    random: () => 0,
    retry: { maxAttempts: 4, initialDelayMs: 10, maxDelayMs: 25, factor: 2 },
  });
  return { adapter, calls, sleeps };
}

describe("lock retry", () => {
  it("retries collisions with capped exponential backoff, then succeeds", async () => {
    const { adapter, calls, sleeps } = scripted([lockFailure, lockFailure, lockFailure, ok]);
    expect(await adapter.setStatus("TASK-1", "Done")).toEqual({ status: "applied" });
    expect(sleeps).toEqual([10, 20, 25]);
    expect(calls.filter((c) => c.file === "backlog")).toHaveLength(4);
  });

  it("gives up after maxAttempts with a lock error", async () => {
    const { adapter, sleeps } = scripted([lockFailure, lockFailure, lockFailure, lockFailure, ok]);
    const error = await adapter.setStatus("TASK-1", "Done").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BacklogLockError);
    expect((error as BacklogLockError).attempts).toBe(4);
    expect(sleeps).toHaveLength(3);
  });

  it("does not retry other failures and does not treat the message as a lock on exit 0", async () => {
    const failing = scripted([{ exitCode: 2, stdout: "", stderr: "boom" }]);
    const error = await failing.adapter.setStatus("TASK-1", "Done").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BacklogCommandError);
    expect(error).not.toBeInstanceOf(BacklogLockError);
    expect((error as BacklogCommandError).exitCode).toBe(2);
    expect((error as BacklogCommandError).stderr).toBe("boom");
    expect(failing.sleeps).toEqual([]);

    const quiet = scripted([{ exitCode: 0, stdout: LOCK_COLLISION_MESSAGE, stderr: "" }]);
    expect(await quiet.adapter.setStatus("TASK-1", "Done")).toEqual({ status: "applied" });
  });
});

describe("command construction", () => {
  it("passes argument arrays and selects the project through BACKLOG_CWD", async () => {
    const { adapter, calls } = scripted([]);
    await adapter.addComment("TASK-1", "hello; rm -rf /", "@factory");
    await adapter.setAssignees("TASK-1", ["@a", "@b"]);
    await adapter.setAssignees("TASK-1", []);
    const edits = calls.filter((c) => c.file === "backlog");
    expect(edits[0]?.args).toEqual(["task", "edit", "TASK-1", "--comment", "hello; rm -rf /", "--comment-author", "@factory"]);
    expect(edits[1]?.args).toEqual(["task", "edit", "TASK-1", "--assignee", "@a,@b"]);
    expect(edits[2]?.args).toEqual(["task", "edit", "TASK-1", "--assignee", ""]);
    expect(edits[0]?.env?.BACKLOG_CWD).toBe(PROJECT);
    expect(edits[0]?.env?.ASDF_NODEJS_VERSION).toBeTruthy();
    expect(calls[0]).toMatchObject({ file: "git", args: ["-C", PROJECT, "branch", "--show-current"] });
  });

  it("rejects malformed read output with a parse error", async () => {
    const adapter = new BacklogAdapter({
      projectPath: PROJECT,
      baseBranch: "main",
      mutex: new KeyedMutex(),
      exec: async () => ({ exitCode: 0, stdout: JSON.stringify({ schemaVersion: 2, kind: "task-list", tasks: [] }), stderr: "" }),
    });
    await expect(adapter.listTasks()).rejects.toBeInstanceOf(BacklogParseError);
  });

  it("resolves the backlog binary beside node when present", () => {
    expect(resolveBacklogExecutable("/x/bin/node", () => true)).toBe("/x/bin/backlog");
    expect(resolveBacklogExecutable("/x/bin/node", () => false)).toBe("backlog");
  });
});

describe("held writes", () => {
  it("holds off base, runs nothing, and reports a detached HEAD as an error", async () => {
    const off = scripted([], { exitCode: 0, stdout: "feature\n", stderr: "" });
    const result = await off.adapter.setStatus("TASK-1", "Done");
    expect(result).toMatchObject({ status: "held", branch: "feature" });
    expect(off.calls.filter((c) => c.file === "backlog")).toEqual([]);

    const detached = scripted([], { exitCode: 0, stdout: "\n", stderr: "" });
    await expect(detached.adapter.setStatus("TASK-1", "Done")).rejects.toBeInstanceOf(BacklogCheckoutError);
  });

  it("flushWriteQueue stops at the first failure and keeps the rest queued", async () => {
    const queue = new InMemoryWriteQueue();
    await queue.enqueue({ kind: "set-status", taskId: "T", status: "A" });
    await queue.enqueue({ kind: "set-status", taskId: "T", status: "B" });
    await queue.enqueue({ kind: "set-status", taskId: "T", status: "C" });
    const applied: string[] = [];
    const result = await flushWriteQueue(queue, async (op) => {
      if (op.kind === "set-status" && op.status === "B") throw new Error("nope");
      applied.push(op.kind === "set-status" ? op.status : "?");
    });
    expect(applied).toEqual(["A"]);
    expect(result).toMatchObject({ flushed: 1, remaining: 2 });
    expect((await queue.list()).map((h) => (h.op.kind === "set-status" ? h.op.status : ""))).toEqual(["B", "C"]);
  });
});

function viewJson(plan: string | null): ExecResult {
  const task = { id: "TASK-1", title: "t", status: "To Do", implementationPlan: plan };
  return { exitCode: 0, stdout: JSON.stringify({ schemaVersion: 1, kind: "task-view", task }), stderr: "" };
}

const offBase: ExecResult = { exitCode: 0, stdout: "feature\n", stderr: "" };

/** Fake CLI: `task view` answers come from `views`, `task edit` answers from `edits` (default ok). */
function scriptedPlan(views: ExecResult[], edits: ExecResult[], onBranch: ExecResult = onBase) {
  const calls: (readonly string[])[] = [];
  const dropped: { reason: string }[] = [];
  const exec: ExecFn = async (file, args) => {
    if (file === "git") return onBranch;
    calls.push(args);
    if (args[1] === "view") return views.shift() ?? views.at(-1) ?? ok;
    return edits.shift() ?? ok;
  };
  const queue = new InMemoryWriteQueue();
  const adapter = new BacklogAdapter({
    projectPath: PROJECT,
    baseBranch: "main",
    exec,
    queue,
    mutex: new KeyedMutex(),
    backlogExecutable: "backlog",
    sleep: async () => undefined,
    random: () => 0,
    onDroppedWrite: ({ reason }) => dropped.push({ reason }),
  });
  return { adapter, calls, queue, dropped };
}

describe("merge-plan writes", () => {
  it("reads and merges again on every lock retry, so an edit made between attempts is kept", async () => {
    const { adapter, calls } = scriptedPlan([viewJson("first plan"), viewJson("operator edit")], [lockFailure, ok]);
    expect(await adapter.mergePlan("TASK-1", 3, "run three")).toEqual({ status: "applied" });
    const edits = calls.filter((args) => args[1] === "edit").map((args) => args[4]);
    expect(edits).toHaveLength(2);
    expect(edits[0]).toContain("first plan");
    expect(edits[1]).toContain("operator edit");
    expect(edits[1]).not.toContain("first plan");
    expect(edits[1]).toContain("run three");
  });

  it("drops a held merge whose task cannot be read and applies the writes behind it", async () => {
    const missing: ExecResult = { exitCode: 1, stdout: "", stderr: "Task not found" };
    const { adapter, queue, calls, dropped } = scriptedPlan([missing], [], offBase);
    await adapter.mergePlan("TASK-1", 1, "lost");
    await adapter.setStatus("TASK-1", "Done");
    expect(await queue.list()).toHaveLength(2);

    const back = scriptedPlan([missing], []);
    for (const held of await queue.list()) await back.queue.enqueue(held.op);
    expect(await back.adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    expect(await back.queue.list()).toEqual([]);
    expect(back.dropped).toHaveLength(1);
    expect(back.dropped[0]?.reason).toContain("Task not found");
    expect(back.calls.filter((args) => args[1] === "edit")).toEqual([["task", "edit", "TASK-1", "--status", "Done"]]);
    expect(calls.filter((args) => args[1] === "edit")).toEqual([]);
    expect(dropped).toEqual([]);
  });

  it("drops a held merge whose task view fails validation", async () => {
    const bad: ExecResult = { exitCode: 0, stdout: JSON.stringify({ schemaVersion: 1, kind: "task-view", task: {} }), stderr: "" };
    const { adapter, queue, dropped } = scriptedPlan([bad], []);
    await queue.enqueue({ kind: "merge-plan", taskId: "TASK-1", runId: 1, text: "x" });
    expect(await adapter.flushHeld()).toEqual({ flushed: 1, remaining: 0 });
    expect(dropped).toHaveLength(1);
  });

  it("keeps other merge failures queued", async () => {
    const { adapter, queue } = scriptedPlan([viewJson(null)], [{ exitCode: 2, stdout: "", stderr: "boom" }]);
    await queue.enqueue({ kind: "merge-plan", taskId: "TASK-1", runId: 1, text: "x" });
    expect(await adapter.flushHeld()).toMatchObject({ flushed: 0, remaining: 1 });
  });
});

describe("queue-subtask writes", () => {
  const view = (status: string, assignees: string[]): ExecResult => ({
    exitCode: 0,
    stdout: JSON.stringify({ schemaVersion: 1, kind: "task-view", task: { id: "TASK-1", title: "t", status, assignees } }),
    stderr: "",
  });
  const options = { assignee: "@factory", readyStatus: "Up Next", leaveAloneStatuses: ["Done", "In Progress"] };
  const edits = (calls: (readonly string[])[]) => calls.filter((args) => args[1] === "edit");

  it("assigns and sets the ready status in one edit when the subtask is still eligible", async () => {
    const { adapter, calls } = scriptedPlan([view("To Do", [])], []);
    expect(await adapter.queueSubtask("TASK-1", options)).toEqual({ status: "applied" });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--assignee", "@factory", "--status", "Up Next"]]);
  });

  it("skips a subtask that now has another assignee or is in a leave-alone status", async () => {
    for (const current of [view("To Do", ["@someone"]), view("In Progress", [])]) {
      const { adapter, calls } = scriptedPlan([current], []);
      await adapter.queueSubtask("TASK-1", options);
      expect(edits(calls)).toEqual([]);
    }
  });

  it("holds the write off base and re-reads the task when it is replayed, so a later assignee is kept", async () => {
    const held = scriptedPlan([], [], offBase);
    expect(await held.adapter.queueSubtask("TASK-1", options)).toMatchObject({ status: "held" });
    expect(held.calls).toEqual([]);
    const back = scriptedPlan([view("To Do", ["@someone"])], []);
    for (const entry of await held.queue.list()) await back.queue.enqueue(entry.op);
    expect(await back.adapter.flushHeld()).toEqual({ flushed: 1, remaining: 0 });
    expect(edits(back.calls)).toEqual([]);
  });
});

function criteriaView(texts: string[]): ExecResult {
  const task = {
    id: "TASK-1",
    title: "t",
    status: "To Do",
    path: "backlog/tasks/task-1 - t.md",
    acceptanceCriteria: texts.map((text, i) => ({ index: i + 1, text, checked: false })),
  };
  return { exitCode: 0, stdout: JSON.stringify({ schemaVersion: 1, kind: "task-view", task }), stderr: "" };
}

describe("editCriteria", () => {
  const edits = (calls: readonly (readonly string[])[]) => calls.filter((args) => args[1] === "edit");
  const none = { remove: [], amend: [], add: [] };

  it("replaces the list in order: removals dropped, amendments in place, additions last", async () => {
    const { adapter, calls } = scriptedPlan([criteriaView(["a", "b", "c"])], []);
    const change = { remove: [{ number: 1, text: "a" }], amend: [{ number: 3, text: "c", newText: "c2" }], add: ["d", "e"] };
    expect(await adapter.editCriteria("TASK-1", change)).toEqual({ status: "applied" });
    expect(edits(calls)).toEqual([
      ["task", "edit", "TASK-1", "--acceptance-criteria", "b", "--acceptance-criteria", "c2", "--acceptance-criteria", "d", "--acceptance-criteria", "e"],
    ]);
  });

  it("clears the list when every criterion is removed and nothing is added", async () => {
    const { adapter, calls } = scriptedPlan([criteriaView(["a"])], []);
    await adapter.editCriteria("TASK-1", { ...none, remove: [{ number: 1, text: "a" }] });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--clear-ac"]]);
  });

  it("skips a removal or amendment whose text no longer sits at that number and an addition that already exists", async () => {
    const { adapter, calls } = scriptedPlan([criteriaView(["operator rewrote this", "d"])], []);
    await adapter.editCriteria("TASK-1", {
      remove: [{ number: 1, text: "a" }],
      amend: [{ number: 2, text: "other", newText: "x" }],
      add: ["d", "e"],
    });
    expect(edits(calls)).toEqual([
      ["task", "edit", "TASK-1", "--acceptance-criteria", "operator rewrote this", "--acceptance-criteria", "d", "--acceptance-criteria", "e"],
    ]);
  });

  it("makes no edit when the change was already applied", async () => {
    const { adapter, calls } = scriptedPlan([criteriaView(["b", "c2", "d"])], []);
    const change = { remove: [{ number: 1, text: "a" }], amend: [{ number: 3, text: "c", newText: "c2" }], add: ["d"] };
    expect(await adapter.editCriteria("TASK-1", change)).toEqual({ status: "applied" });
    expect(edits(calls)).toEqual([]);
  });

  it("makes no call when all lists are empty", async () => {
    const { adapter, calls } = scriptedPlan([], []);
    await adapter.editCriteria("TASK-1", none);
    expect(calls).toEqual([]);
  });

  it("reads the task again on every lock retry", async () => {
    const { adapter, calls } = scriptedPlan([criteriaView(["a"]), criteriaView(["a", "d"])], [lockFailure, ok]);
    await adapter.editCriteria("TASK-1", { ...none, add: ["d"] });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--acceptance-criteria", "a", "--acceptance-criteria", "d"]]);
    expect(calls.filter((args) => args[1] === "view")).toHaveLength(2);
  });

  it("holds the write while the checkout is off base and applies it on replay in order", async () => {
    const held = scriptedPlan([], [], offBase);
    expect(await held.adapter.editCriteria("TASK-1", { ...none, add: ["d"] })).toMatchObject({ status: "held" });
    await held.adapter.setStatus("TASK-1", "Done");
    expect((await held.queue.list()).map((q) => q.op.kind)).toEqual(["edit-criteria", "set-status"]);

    const back = scriptedPlan([criteriaView(["a"])], []);
    for (const entry of await held.queue.list()) await back.queue.enqueue(entry.op);
    expect(await back.adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    expect(edits(back.calls)).toEqual([
      ["task", "edit", "TASK-1", "--acceptance-criteria", "a", "--acceptance-criteria", "d"],
      ["task", "edit", "TASK-1", "--status", "Done"],
    ]);
  });

  it("drops a held write whose task cannot be read so the writes behind it still apply", async () => {
    const missing: ExecResult = { exitCode: 1, stdout: "", stderr: "Task not found" };
    const held = scriptedPlan([], [], offBase);
    await held.adapter.editCriteria("TASK-1", { ...none, add: ["d"] });
    await held.adapter.setStatus("TASK-1", "Done");
    const back = scriptedPlan([missing], []);
    for (const entry of await held.queue.list()) await back.queue.enqueue(entry.op);
    expect(await back.adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    expect(back.dropped).toHaveLength(1);
    expect(edits(back.calls)).toEqual([["task", "edit", "TASK-1", "--status", "Done"]]);
  });

  describe("commit on the base branch", () => {
    /** A fake where `git diff --cached --quiet` reports a difference (exit 1) unless `clean` is set. */
    function withGit(views: ExecResult[], clean: boolean, failCommit = false) {
      const git: (readonly string[])[] = [];
      const exec: ExecFn = async (file, args) => {
        if (file === "git") {
          git.push(args);
          if (args.includes("branch")) return onBase;
          if (args.includes("diff")) return { exitCode: clean ? 0 : 1, stdout: "", stderr: "" };
          if (args.includes("commit") && failCommit) return { exitCode: 1, stdout: "", stderr: "hook failed" };
          return ok;
        }
        return args[1] === "view" ? (views.shift() ?? views.at(-1)!) : ok;
      };
      const adapter = new BacklogAdapter({ projectPath: PROJECT, baseBranch: "main", exec, mutex: new KeyedMutex(), backlogExecutable: "backlog", sleep: async () => undefined });
      return { adapter, git };
    }
    const commitCalls = (git: (readonly string[])[]) => git.filter((args) => args[2] === "add" || args.includes("commit") || args.includes("diff"));
    const path = "backlog/tasks/task-1 - t.md";

    it("stages and commits only the task file after the edit", async () => {
      const { adapter, git } = withGit([criteriaView(["a"])], false);
      await adapter.editCriteria("TASK-1", { remove: [], amend: [], add: ["d"] });
      expect(commitCalls(git)).toEqual([
        ["-C", PROJECT, "add", "--", path],
        ["-C", PROJECT, "diff", "--cached", "--quiet", "--", path],
        ["-C", PROJECT, "commit", "-m", "factory: update acceptance criteria of TASK-1", "--", path],
      ]);
    });

    it("finishes the commit on a replay whose edit has nothing left to change, and commits nothing when the file is clean", async () => {
      const dirty = withGit([criteriaView(["a", "d"])], false);
      await dirty.adapter.editCriteria("TASK-1", { remove: [], amend: [], add: ["d"] });
      expect(dirty.git.some((args) => args.includes("commit"))).toBe(true);
      const clean = withGit([criteriaView(["a", "d"])], true);
      await clean.adapter.editCriteria("TASK-1", { remove: [], amend: [], add: ["d"] });
      expect(clean.git.some((args) => args.includes("commit"))).toBe(false);
    });

    it("rejects when the commit fails, so a held replay stays queued", async () => {
      const { adapter } = withGit([criteriaView(["a"])], false, true);
      await expect(adapter.editCriteria("TASK-1", { remove: [], amend: [], add: ["d"] })).rejects.toBeInstanceOf(BacklogCheckoutError);
    });
  });
});

function dodView(texts: string[]): ExecResult {
  const task = {
    id: "TASK-1",
    title: "t",
    status: "To Do",
    path: "backlog/tasks/task-1 - t.md",
    definitionOfDone: texts.map((text, i) => ({ index: i + 1, text, checked: false })),
  };
  return { exitCode: 0, stdout: JSON.stringify({ schemaVersion: 1, kind: "task-view", task }), stderr: "" };
}

describe("editDefinitionOfDone", () => {
  const edits = (calls: readonly (readonly string[])[]) => calls.filter((args) => args[1] === "edit");
  const none = { remove: [], add: [] };

  it("adds items", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a"])], []);
    expect(await adapter.editDefinitionOfDone("TASK-1", { ...none, add: ["d", " e "] })).toEqual({ status: "applied" });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--dod", "d", "--dod", "e"]]);
  });

  it("removes items by their numbers before the edit", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a", "b", "c"])], []);
    await adapter.editDefinitionOfDone("TASK-1", { ...none, remove: [{ number: 3, text: "c" }, { number: 1, text: " a " }] });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--remove-dod", "1", "--remove-dod", "3"]]);
  });

  it("removes and adds in one call", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a", "b"])], []);
    await adapter.editDefinitionOfDone("TASK-1", { remove: [{ number: 2, text: "b" }], add: ["z"] });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--remove-dod", "2", "--dod", "z"]]);
  });

  it("skips a removal whose text is not at that number, in either direction, and an addition that exists", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a", "d"])], []);
    await adapter.editDefinitionOfDone("TASK-1", { remove: [{ number: 1, text: "wrong" }, { number: 1, text: "d" }, { number: 2, text: "a" }], add: ["d", "d", "e"] });
    expect(edits(calls)).toEqual([["task", "edit", "TASK-1", "--dod", "e"]]);
  });

  it("makes no edit when a removal's text is also added, so a replay does not clear a check or commit again", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a"])], []);
    await adapter.editDefinitionOfDone("TASK-1", { remove: [{ number: 1, text: "a" }], add: ["a"] });
    expect(edits(calls)).toEqual([]);
  });

  it("ignores blank additions", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a"])], []);
    await adapter.editDefinitionOfDone("TASK-1", { ...none, add: ["", "   "] });
    expect(edits(calls)).toEqual([]);
  });

  it("makes no edit when the change was already applied", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["b", "d"])], []);
    await adapter.editDefinitionOfDone("TASK-1", { remove: [{ number: 1, text: "a" }], add: ["d"] });
    expect(edits(calls)).toEqual([]);
  });

  it("makes no call when both lists are empty", async () => {
    const { adapter, calls } = scriptedPlan([], []);
    await adapter.editDefinitionOfDone("TASK-1", none);
    expect(calls).toEqual([]);
  });

  it("reads the task again on every lock retry", async () => {
    const { adapter, calls } = scriptedPlan([dodView(["a"]), dodView(["a", "d"])], [lockFailure, ok]);
    await adapter.editDefinitionOfDone("TASK-1", { remove: [], add: ["d", "e"] });
    expect(edits(calls)).toEqual([
      ["task", "edit", "TASK-1", "--dod", "d", "--dod", "e"],
      ["task", "edit", "TASK-1", "--dod", "e"],
    ]);
    expect(calls.filter((args) => args[1] === "view")).toHaveLength(2);
  });

  it("holds the write while the checkout is off base and applies it on replay in order", async () => {
    const held = scriptedPlan([], [], offBase);
    expect(await held.adapter.editDefinitionOfDone("TASK-1", { ...none, add: ["d"] })).toMatchObject({ status: "held" });
    await held.adapter.setStatus("TASK-1", "Done");
    expect((await held.queue.list()).map((q) => q.op.kind)).toEqual(["edit-dod", "set-status"]);

    const back = scriptedPlan([dodView(["a"])], []);
    for (const entry of await held.queue.list()) await back.queue.enqueue(entry.op);
    expect(await back.adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    expect(edits(back.calls)).toEqual([
      ["task", "edit", "TASK-1", "--dod", "d"],
      ["task", "edit", "TASK-1", "--status", "Done"],
    ]);
  });

  it("drops a held write whose task cannot be read so the writes behind it still apply", async () => {
    const missing: ExecResult = { exitCode: 1, stdout: "", stderr: "Task not found" };
    const held = scriptedPlan([], [], offBase);
    await held.adapter.editDefinitionOfDone("TASK-1", { ...none, add: ["d"] });
    await held.adapter.setStatus("TASK-1", "Done");
    const back = scriptedPlan([missing], []);
    for (const entry of await held.queue.list()) await back.queue.enqueue(entry.op);
    expect(await back.adapter.flushHeld()).toEqual({ flushed: 2, remaining: 0 });
    expect(back.dropped).toHaveLength(1);
    expect(edits(back.calls)).toEqual([["task", "edit", "TASK-1", "--status", "Done"]]);
  });

  describe("commit on the base branch and the project config", () => {
    function withGit(failCommit = false) {
      const git: (readonly string[])[] = [];
      const backlog: (readonly string[])[] = [];
      const exec: ExecFn = async (file, args) => {
        if (file === "git") {
          git.push(args);
          if (args.includes("branch")) return onBase;
          if (args.includes("diff")) return { exitCode: 1, stdout: "", stderr: "" };
          if (args.includes("commit") && failCommit) return { exitCode: 1, stdout: "", stderr: "hook failed" };
          return ok;
        }
        backlog.push(args);
        return args[1] === "view" ? dodView(["a"]) : ok;
      };
      const adapter = new BacklogAdapter({ projectPath: PROJECT, baseBranch: "main", exec, mutex: new KeyedMutex(), backlogExecutable: "backlog", sleep: async () => undefined });
      return { adapter, git, backlog };
    }
    const path = "backlog/tasks/task-1 - t.md";

    it("stages and commits only the task file with the definition of done subject, and never touches the config", async () => {
      const { adapter, git, backlog } = withGit();
      await adapter.editDefinitionOfDone("TASK-1", { remove: [{ number: 1, text: "a" }], add: ["d"] });
      expect(git.filter((args) => args[2] === "add" || args.includes("commit") || args.includes("diff"))).toEqual([
        ["-C", PROJECT, "add", "--", path],
        ["-C", PROJECT, "diff", "--cached", "--quiet", "--", path],
        ["-C", PROJECT, "commit", "-m", `${DOD_COMMIT_SUBJECT} TASK-1`, "--", path],
      ]);
      const everything = [...git, ...backlog].flat().join("\n");
      expect(everything).not.toContain("config");
      expect(everything).not.toContain("definition_of_done");
    });

    it("rejects when the commit fails, so a held replay stays queued", async () => {
      const { adapter } = withGit(true);
      await expect(adapter.editDefinitionOfDone("TASK-1", { remove: [], add: ["d"] })).rejects.toBeInstanceOf(BacklogCheckoutError);
    });
  });
});

describe("checkItems", () => {
  it("passes each number as --check-ac or --check-dod in one edit", async () => {
    const { adapter, calls } = scripted([]);
    expect(await adapter.checkItems("TASK-1", { ac: [1, 3], dod: [2] })).toEqual({ status: "applied" });
    const edit = calls.find((c) => c.file === "backlog")!;
    expect(edit.args).toEqual(["task", "edit", "TASK-1", "--check-ac", "1", "--check-ac", "3", "--check-dod", "2"]);
  });

  it("makes no call when there is nothing to check", async () => {
    const { adapter, calls } = scripted([]);
    expect(await adapter.checkItems("TASK-1", { ac: [], dod: [] })).toEqual({ status: "applied" });
    expect(calls).toEqual([]);
  });
});

describe("createTask", () => {
  const created: ExecResult = { exitCode: 0, stdout: "File: /p/backlog/tasks/task-7 - x.md\n\nTask TASK-7 - Check: it's \"q\"\n=====\n", stderr: "" };

  it("runs task create with the title, description, no assignee and the dependency, and returns the new id", async () => {
    const { adapter, calls } = scripted([created]);
    const result = await adapter.createTask({ title: "Check: it's \"q\"", description: "line one\nline two", labels: ["a", "b"], dependsOn: ["TASK-1"] });
    expect(result).toEqual({ id: "TASK-7" });
    const create = calls.find((c) => c.file === "backlog")!;
    expect(create.args).toEqual(["task", "create", "Check: it's \"q\"", "-d", "line one\nline two", "-a", "", "--plain", "-l", "a,b", "--dep", "TASK-1"]);
  });

  it("retries a lock collision", async () => {
    const { adapter, calls } = scripted([lockFailure, created]);
    expect(await adapter.createTask({ title: "t", description: "d" })).toEqual({ id: "TASK-7" });
    expect(calls.filter((c) => c.file === "backlog")).toHaveLength(2);
  });

  it("throws a checkout error and runs nothing when the checkout is off base", async () => {
    const { adapter, calls } = scripted([created], { exitCode: 0, stdout: "feature\n", stderr: "" });
    await expect(adapter.createTask({ title: "t", description: "d" })).rejects.toBeInstanceOf(BacklogCheckoutError);
    expect(calls.filter((c) => c.file === "backlog")).toEqual([]);
  });

  it("throws a parse error when the output has no task line", async () => {
    const { adapter } = scripted([{ exitCode: 0, stdout: "Created something\n", stderr: "" }]);
    await expect(adapter.createTask({ title: "t", description: "d" })).rejects.toBeInstanceOf(BacklogParseError);
  });
});

describe("setLabels", () => {
  it("adds and removes labels with the add and remove flags in one edit, one flag per label", async () => {
    const { adapter, calls } = scripted([]);
    expect(await adapter.setLabels("TASK-1", { add: ["factory:plan"], remove: ["factory:queued", "factory:blocked"] })).toEqual({ status: "applied" });
    const edit = calls.find((c) => c.file === "backlog")!;
    expect(edit.args).toEqual(["task", "edit", "TASK-1", "--add-label", "factory:plan", "--remove-label", "factory:queued", "--remove-label", "factory:blocked"]);
  });

  it("passes only the flag that has labels, and never the replace-all flag", async () => {
    const { adapter, calls } = scripted([]);
    await adapter.setLabels("TASK-1", { add: [], remove: ["factory:queued"] });
    const edit = calls.find((c) => c.file === "backlog")!;
    expect(edit.args).toEqual(["task", "edit", "TASK-1", "--remove-label", "factory:queued"]);
    expect(edit.args).not.toContain("--label");
  });

  it("makes no call when there is nothing to add or remove", async () => {
    const { adapter, calls } = scripted([]);
    expect(await adapter.setLabels("TASK-1", { add: [], remove: [] })).toEqual({ status: "applied" });
    expect(calls).toEqual([]);
  });

  it("retries after a lock collision", async () => {
    const { adapter, calls, sleeps } = scripted([lockFailure]);
    expect(await adapter.setLabels("TASK-1", { add: ["factory:plan"], remove: [] })).toEqual({ status: "applied" });
    expect(calls.filter((c) => c.file === "backlog")).toHaveLength(2);
    expect(sleeps).toHaveLength(1);
  });

  it("holds the write while the main checkout is off its base branch and replays it later", async () => {
    const { adapter, calls } = scripted([], { exitCode: 0, stdout: "feature\n", stderr: "" });
    const result = await adapter.setLabels("TASK-1", { add: ["factory:plan"], remove: [] });
    expect(result.status).toBe("held");
    expect(calls.filter((c) => c.file === "backlog")).toEqual([]);
    expect((await adapter.queue.list()).map((q) => q.op)).toEqual([{ kind: "set-labels", taskId: "TASK-1", add: ["factory:plan"], remove: [] }]);
  });
});
