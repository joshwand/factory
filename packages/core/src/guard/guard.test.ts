import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookInput } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkBacklogUntouched, REVERT_COMMIT_MESSAGE } from "./backlog-check.js";
import {
  buildGuardHook,
  commandRunsGitPush,
  DENY_BACKLOG_MESSAGE,
  DENY_OUTSIDE_WORKTREE_MESSAGE,
  DENY_PUSH_MESSAGE,
  GUARD_HOOK_MATCHER,
} from "./hook.js";

const BACKLOG = "backlog";
const TASK_FILE = "backlog/tasks/task-1 - Thing.md";
const EXTRA_TASK_FILE = "backlog/tasks/task-2 - Other.md";

let dir: string;
let wt: string;
let base: string;

const g = (args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: wt, encoding: "utf8" }).trim();
const write = (rel: string, text: string) => {
  mkdirSync(join(wt, rel, ".."), { recursive: true });
  writeFileSync(join(wt, rel), text);
};
const commitAll = (msg: string) => {
  g(["add", "-A"]);
  g(["commit", "-q", "-m", msg]);
};

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "factory-guard-")));
  wt = join(dir, "wt");
  mkdirSync(wt);
  g(["init", "-q", "-b", "main"]);
  write(TASK_FILE, "status: To Do\n");
  write("src/a.ts", "a\n");
  commitAll("base");
  base = g(["rev-parse", "HEAD"]);
  g(["checkout", "-q", "-b", "factory/run"]);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("checkBacklogUntouched", () => {
  it("is clean when only code changed", async () => {
    write("src/a.ts", "changed\n");
    commitAll("code");
    write("src/b.ts", "untracked\n");
    expect(await checkBacklogUntouched({ worktreePath: wt, baseRef: base, backlogDir: BACKLOG })).toEqual({ clean: true });
    expect(readFileSync(join(wt, "src/b.ts"), "utf8")).toBe("untracked\n");
  });

  it("reverts an uncommitted edit, a new untracked file and a deletion", async () => {
    write("backlog/tasks/task-3 - Gone.md", "x\n");
    g(["add", "-A"]);
    g(["commit", "-q", "-m", "x"]);
    const baseWithThree = g(["rev-parse", "HEAD"]);
    write(TASK_FILE, "status: Done\n");
    write(EXTRA_TASK_FILE, "new\n");
    rmSync(join(wt, "backlog/tasks/task-3 - Gone.md"));
    write("src/keep.ts", "keep\n");
    const result = await checkBacklogUntouched({ worktreePath: wt, baseRef: baseWithThree, backlogDir: BACKLOG });
    expect(result).toEqual({
      clean: false,
      paths: [EXTRA_TASK_FILE, TASK_FILE, "backlog/tasks/task-3 - Gone.md"].sort(),
      reverted: true,
      revertCommitCreated: false,
    });
    expect(readFileSync(join(wt, TASK_FILE), "utf8")).toBe("status: To Do\n");
    expect(existsSync(join(wt, EXTRA_TASK_FILE))).toBe(false);
    expect(existsSync(join(wt, "backlog/tasks/task-3 - Gone.md"))).toBe(true);
    expect(readFileSync(join(wt, "src/keep.ts"), "utf8")).toBe("keep\n");
    expect(g(["rev-parse", "HEAD"])).toBe(baseWithThree);
  });

  it("reverts committed task-file changes with a revert commit and keeps code commits", async () => {
    write(TASK_FILE, "status: Done\n");
    write(EXTRA_TASK_FILE, "new\n");
    write("src/a.ts", "agent code\n");
    commitAll("agent commit");
    const result = await checkBacklogUntouched({ worktreePath: wt, baseRef: base, backlogDir: BACKLOG });
    expect(result).toEqual({
      clean: false,
      paths: [EXTRA_TASK_FILE, TASK_FILE].sort(),
      reverted: true,
      revertCommitCreated: true,
    });
    expect(g(["log", "-1", "--format=%s"])).toBe(REVERT_COMMIT_MESSAGE);
    expect(g(["diff", "--name-only", base, "HEAD", "--", BACKLOG])).toBe("");
    expect(g(["diff", "--name-only", base, "HEAD"])).toBe("src/a.ts");
    expect(g(["status", "--porcelain"])).toBe("");
    expect(existsSync(join(wt, EXTRA_TASK_FILE))).toBe(false);
    expect(await checkBacklogUntouched({ worktreePath: wt, baseRef: base, backlogDir: BACKLOG })).toEqual({ clean: true });
  });

  it("handles committed and uncommitted changes together", async () => {
    write(TASK_FILE, "status: Done\n");
    commitAll("agent commit");
    write(TASK_FILE, "status: Done\nnotes\n");
    const result = await checkBacklogUntouched({ worktreePath: wt, baseRef: base, backlogDir: BACKLOG });
    expect(result.clean).toBe(false);
    expect(g(["diff", "--name-only", base, "--", BACKLOG])).toBe("");
    expect(readFileSync(join(wt, TASK_FILE), "utf8")).toBe("status: To Do\n");
  });
});

describe("guard hook", () => {
  const hook = () => buildGuardHook({ worktreePath: wt, backlogDir: BACKLOG });
  const run = async (tool_name: string, tool_input: unknown) => {
    const input = { hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: "t" } as unknown as HookInput;
    return hook().hooks[0]!(input, "t", { signal: new AbortController().signal });
  };
  const decision = (out: Record<string, unknown>) =>
    (out["hookSpecificOutput"] as { permissionDecision?: string; permissionDecisionReason?: string } | undefined) ?? {};

  it("matches the guarded tools", () => {
    expect(hook().matcher).toBe(GUARD_HOOK_MATCHER);
    expect(GUARD_HOOK_MATCHER.split("|").sort()).toEqual(["Bash", "Edit", "MultiEdit", "NotebookEdit", "Write"]);
  });

  it("allows writes inside the worktree, absolute and relative, existing or new", async () => {
    expect(await run("Write", { file_path: join(wt, "src/new/deep.ts"), content: "x" })).toEqual({});
    expect(await run("Edit", { file_path: "src/a.ts" })).toEqual({});
    expect(await run("MultiEdit", { file_path: "./src/../src/a.ts" })).toEqual({});
    expect(await run("NotebookEdit", { notebook_path: join(wt, "n.ipynb") })).toEqual({});
  });

  it("denies writes outside the worktree: absolute, parent-relative, sibling-prefix and symlink", async () => {
    const outside = join(dir, "outside.txt");
    mkdirSync(join(dir, "wt-sibling"));
    symlinkSync(join(dir, "wt-sibling"), join(wt, "link"));
    for (const [tool, input] of [
      ["Write", { file_path: outside }],
      ["Edit", { file_path: "../outside.txt" }],
      ["MultiEdit", { file_path: "src/../../outside.txt" }],
      ["NotebookEdit", { notebook_path: join(dir, "n.ipynb") }],
      ["Write", { file_path: join(dir, "wt-sibling", "x") }],
      ["Write", { file_path: "link/x.txt" }],
      ["Write", { file_path: "/etc/hosts" }],
    ] as const) {
      const out = decision(await run(tool, input));
      expect(out.permissionDecision, JSON.stringify(input)).toBe("deny");
      expect(out.permissionDecisionReason).toBe(DENY_OUTSIDE_WORKTREE_MESSAGE);
    }
  });

  it("denies writes under the backlog folder, including via .. and new files", async () => {
    for (const p of [TASK_FILE, join(wt, TASK_FILE), "src/../backlog/tasks/x.md", "backlog/new/dir/file.md", "backlog"]) {
      const out = decision(await run("Edit", { file_path: p }));
      expect(out.permissionDecision, p).toBe("deny");
      expect(out.permissionDecisionReason).toBe(DENY_BACKLOG_MESSAGE);
    }
    expect(await run("Write", { file_path: "backlog-notes.md" })).toEqual({});
  });

  it("denies an edit with no readable path", async () => {
    expect(decision(await run("Write", {})).permissionDecision).toBe("deny");
  });

  it("denies git push and allows other bash commands", async () => {
    for (const command of [
      "git push",
      "git push origin HEAD",
      "git -C /tmp/x push --force",
      "cd x && git push",
      "git add . && git commit -m ok; git push -u origin b",
      "FOO=1 /usr/bin/git push",
      "bash -c 'git push origin main'",
      "echo hi | xargs git push",
    ]) {
      const out = decision(await run("Bash", { command }));
      expect(out.permissionDecision, command).toBe("deny");
      expect(out.permissionDecisionReason).toBe(DENY_PUSH_MESSAGE);
    }
    for (const command of ["git status", 'git commit -m "do not git push"', "echo git push", "git pull", "ls push", "git log --grep push"]) {
      expect(await run("Bash", { command }), command).toEqual({});
    }
  });

  it("ignores other tools", async () => {
    expect(await run("Read", { file_path: "/etc/hosts" })).toEqual({});
  });

  it("commandRunsGitPush handles an empty command", () => {
    expect(commandRunsGitPush("")).toBe(false);
  });
});
