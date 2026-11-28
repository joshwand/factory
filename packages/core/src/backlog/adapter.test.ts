import { tmpdir } from "node:os";
import { realpathSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BacklogAdapter, LOCK_COLLISION_MESSAGE } from "./adapter.js";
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
