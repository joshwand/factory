import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HookInput } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TEST_RUN_LOG_FILE, VERIFICATION_PLAN_FILE } from "../engine/constants.js";
import { buildGuardHook, DENY_PUSH_MESSAGE, DENY_VERIFY_PLAN_MESSAGE, DENY_VERIFY_TEST_LOG_MESSAGE, DENY_VERIFY_WRITE_MESSAGE } from "./hook.js";
import { SHARED_EXCLUDE_LABEL, SHARED_HOOKS_LABEL, snapshotWorktree, worktreeChanges } from "./worktree-snapshot.js";

let dir: string;
let wt: string;
let evidence: string;

const g = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: wt, encoding: "utf8" }).trim();
const write = (rel: string, text: string) => {
  mkdirSync(dirname(join(wt, rel)), { recursive: true });
  writeFileSync(join(wt, rel), text);
};

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "factory-verify-guard-")));
  wt = join(dir, "wt");
  evidence = join(dir, "evidence");
  mkdirSync(wt);
  mkdirSync(evidence);
  g("init", "-q", "-b", "main");
  write(".gitignore", "dist/\nnode_modules/\n");
  write("src/a.ts", "a\n");
  write("src/b.ts", "b\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("guard hook in verify mode", () => {
  const run = async (tool_name: string, tool_input: unknown) => {
    const hook = buildGuardHook({ worktreePath: wt, backlogDir: "backlog", verifyEvidenceDir: evidence });
    const input = { hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: "t" } as unknown as HookInput;
    return hook.hooks[0]!(input, "t", { signal: new AbortController().signal });
  };
  const reason = (out: Record<string, unknown>) =>
    (out["hookSpecificOutput"] as { permissionDecisionReason?: string } | undefined)?.permissionDecisionReason;

  it("allows file tools to write inside the evidence folder, new files and subfolders included", async () => {
    expect(await run("Write", { file_path: join(evidence, "shot.png") })).toEqual({});
    expect(await run("Write", { file_path: join(evidence, "deep/er/notes.md") })).toEqual({});
    expect(await run("Edit", { file_path: join(evidence, "notes.md") })).toEqual({});
  });

  it("denies changing factory's test-run logs but allows other logs beside them", async () => {
    for (const name of [TEST_RUN_LOG_FILE, "test-run-2.log", "test-run-13.log"]) {
      for (const tool of ["Write", "Edit", "MultiEdit"]) {
        expect(reason(await run(tool, { file_path: join(evidence, name) })), `${tool} ${name}`).toBe(DENY_VERIFY_TEST_LOG_MESSAGE);
      }
    }
    expect(await run("Write", { file_path: join(evidence, "test-run-notes.log") })).toEqual({});
    expect(await run("Write", { file_path: join(evidence, "sub", TEST_RUN_LOG_FILE) })).toEqual({});
  });

  it("denies changing the implementer's saved plan file but allows other new files beside it", async () => {
    for (const tool of ["Write", "Edit", "MultiEdit"]) {
      expect(reason(await run(tool, { file_path: join(evidence, VERIFICATION_PLAN_FILE) })), tool).toBe(DENY_VERIFY_PLAN_MESSAGE);
    }
    expect(reason(await run("Write", { file_path: join(evidence, "../evidence/./" + VERIFICATION_PLAN_FILE) }))).toBe(DENY_VERIFY_PLAN_MESSAGE);
    expect(await run("Write", { file_path: join(evidence, "verification-plan-notes.md") })).toEqual({});
    expect(await run("Write", { file_path: join(evidence, "sub", VERIFICATION_PLAN_FILE) })).toEqual({});
  });

  it("denies file tools in the worktree, relative or absolute", async () => {
    for (const [tool, input] of [
      ["Write", { file_path: join(wt, "src/a.ts") }],
      ["Edit", { file_path: "src/a.ts" }],
      ["MultiEdit", { file_path: join(wt, "new.ts") }],
      ["NotebookEdit", { notebook_path: join(wt, "n.ipynb") }],
    ] as const) {
      expect(reason(await run(tool, input)), tool).toBe(DENY_VERIFY_WRITE_MESSAGE);
    }
  });

  it("denies paths elsewhere, a sibling whose name starts with the evidence folder's, and a missing path", async () => {
    mkdirSync(join(dir, "evidence-sibling"));
    expect(reason(await run("Write", { file_path: join(dir, "elsewhere.txt") }))).toBe(DENY_VERIFY_WRITE_MESSAGE);
    expect(reason(await run("Write", { file_path: join(dir, "evidence-sibling/x") }))).toBe(DENY_VERIFY_WRITE_MESSAGE);
    expect(reason(await run("Write", { file_path: join(evidence, "../wt/src/a.ts") }))).toBe(DENY_VERIFY_WRITE_MESSAGE);
    expect(reason(await run("Write", {}))).toBeDefined();
  });

  it("denies a symlink inside the evidence folder that points out of it", async () => {
    symlinkSync(join(wt, "src"), join(evidence, "to-src"));
    symlinkSync(dir, join(evidence, "to-parent"));
    expect(reason(await run("Write", { file_path: join(evidence, "to-src/a.ts") }))).toBe(DENY_VERIFY_WRITE_MESSAGE);
    expect(reason(await run("Write", { file_path: join(evidence, "to-parent/x.txt") }))).toBe(DENY_VERIFY_WRITE_MESSAGE);
  });

  it("still denies git push in Bash and leaves other commands alone", async () => {
    expect(reason(await run("Bash", { command: "git push origin HEAD" }))).toBe(DENY_PUSH_MESSAGE);
    expect(await run("Bash", { command: "pnpm test | tee out.log" })).toEqual({});
  });
});

describe("worktree snapshot", () => {
  const changes = async (act: () => void | Promise<void>) => {
    const before = await snapshotWorktree(wt);
    await act();
    return worktreeChanges(wt, before, await snapshotWorktree(wt));
  };

  it("reports nothing when the worktree is as it was", async () => {
    expect(await changes(() => undefined)).toEqual([]);
  });

  it("reports an edited tracked file, a new untracked file and a deleted file", async () => {
    expect(
      await changes(() => {
        write("src/a.ts", "edited\n");
        write("src/new.ts", "new\n");
        rmSync(join(wt, "src/b.ts"));
      }),
    ).toEqual(["src/a.ts", "src/b.ts", "src/new.ts"]);
  });

  it("ignores git-ignored output such as node_modules and dist", async () => {
    expect(
      await changes(() => {
        write("node_modules/pkg/index.js", "x\n");
        write("dist/out.js", "x\n");
      }),
    ).toEqual([]);
  });

  it("reports a file that was already modified and changed again, but not one left alone", async () => {
    write("src/a.ts", "dirty\n");
    write("scratch.txt", "untracked\n");
    expect(await changes(() => write("src/a.ts", "dirtier\n"))).toEqual(["src/a.ts"]);
  });

  it("reports a file that was dirty and was reverted", async () => {
    write("src/a.ts", "dirty\n");
    expect(await changes(() => {
        g("checkout", "--", "src/a.ts");
      })).toEqual(["src/a.ts"]);
  });

  it("reports the paths of a commit made during the step", async () => {
    expect(
      await changes(() => {
        write("src/c.ts", "c\n");
        g("add", "-A");
        g("commit", "-q", "-m", "agent commit");
      }),
    ).toEqual(["src/c.ts"]);
  });

  it("reports an empty commit as HEAD moving", async () => {
    const result = await changes(() => {
      g("commit", "-q", "--allow-empty", "-m", "empty");
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatch(/^HEAD moved from [0-9a-f]{40} to [0-9a-f]{40}$/);
  });

  it("follows a rename", async () => {
    expect(
      await changes(() => {
        g("mv", "src/a.ts", "src/renamed.ts");
      }),
    ).toEqual(["src/a.ts", "src/renamed.ts"]);
  });

  describe("escapes around git status", () => {
    it("reports an edit to a file marked assume-unchanged, and the flag itself", async () => {
      expect(
        await changes(() => {
          g("update-index", "--assume-unchanged", "src/a.ts");
          write("src/a.ts", "hidden edit\n");
        }),
      ).toEqual(["src/a.ts"]);
    });

    it("reports an edit to a file marked skip-worktree", async () => {
      expect(
        await changes(() => {
          g("update-index", "--skip-worktree", "src/a.ts");
          write("src/a.ts", "hidden edit\n");
        }),
      ).toEqual(["src/a.ts"]);
    });

    it("reports a further edit to a file that was already flagged", async () => {
      g("update-index", "--assume-unchanged", "src/a.ts");
      expect(await changes(() => write("src/a.ts", "edit\n"))).toEqual(["src/a.ts"]);
      expect(await changes(() => undefined)).toEqual([]);
    });

    it("reports a pattern added to the shared info/exclude that hides a new file", async () => {
      expect(
        await changes(() => {
          mkdirSync(join(wt, ".git/info"), { recursive: true });
          writeFileSync(join(wt, ".git/info/exclude"), "secret.txt\n");
          write("secret.txt", "hidden\n");
        }),
      ).toEqual([SHARED_EXCLUDE_LABEL]);
    });

    it("reports a hook written under the shared git dir", async () => {
      expect(
        await changes(() => {
          mkdirSync(join(wt, ".git/hooks"), { recursive: true });
          writeFileSync(join(wt, ".git/hooks/post-commit"), "#!/bin/sh\necho hi\n");
        }),
      ).toEqual([SHARED_HOOKS_LABEL]);
    });

    it("reports a switch to another branch at the same commit", async () => {
      const result = await changes(() => {
        g("checkout", "-q", "-b", "other");
      });
      expect(result).toHaveLength(1);
      expect(result[0]).toBe("HEAD now names refs/heads/other, was refs/heads/main");
    });

    it("reports a detached HEAD at the same commit", async () => {
      const result = await changes(() => {
        g("checkout", "-q", "--detach");
      });
      expect(result).toEqual(["HEAD now names no branch (detached), was refs/heads/main"]);
    });

    it("serialises as plain JSON", async () => {
      const snapshot = await snapshotWorktree(wt);
      expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    });
  });
});
