import { realpathSync } from "node:fs";
import path from "node:path";
import type { HookCallback, HookCallbackMatcher } from "@anthropic-ai/claude-agent-sdk";
import { TEST_RUN_LOG_PATTERN, VERIFICATION_PLAN_FILE } from "../engine/constants.js";

export const TOOL_WRITE = "Write";
export const TOOL_EDIT = "Edit";
export const TOOL_MULTI_EDIT = "MultiEdit";
export const TOOL_NOTEBOOK_EDIT = "NotebookEdit";
export const TOOL_BASH = "Bash";

/** Tool input field that holds the target path, per file-writing tool. */
const PATH_FIELD_BY_TOOL: Record<string, string> = {
  [TOOL_WRITE]: "file_path",
  [TOOL_EDIT]: "file_path",
  [TOOL_MULTI_EDIT]: "file_path",
  [TOOL_NOTEBOOK_EDIT]: "notebook_path",
};

const GUARDED_TOOLS = [...Object.keys(PATH_FIELD_BY_TOOL), TOOL_BASH];
export const GUARD_HOOK_MATCHER = GUARDED_TOOLS.join("|");

export const DENY_OUTSIDE_WORKTREE_MESSAGE =
  "Factory guard: writing outside the run's worktree is not allowed. Keep all edits inside the worktree.";
export const DENY_BACKLOG_MESSAGE =
  "Factory guard: the backlog folder belongs to factory (task status and notes). Do not edit task files; factory records progress from your final summary.";
export const DENY_VERIFY_WRITE_MESSAGE =
  "Factory guard: during verify, file tools may write only inside the run's evidence folder. The worktree must not change.";
export const DENY_VERIFY_PLAN_MESSAGE = `Factory guard: ${VERIFICATION_PLAN_FILE} is the implementer's record of its plan. Verify may add new files to the evidence folder but not change that one.`;
export const DENY_VERIFY_TEST_LOG_MESSAGE =
  "Factory guard: the test-run logs in the evidence folder are factory's own record of its run of verify.tests. Verify may not change them.";
export const DENY_PUSH_MESSAGE =
  "Factory guard: git push is not allowed. Commit on the run branch; factory merges it after review.";
export const DENY_UNREADABLE_INPUT_MESSAGE = "Factory guard: could not read the target path of this edit, so it was denied.";

export interface GuardHookOptions {
  /** The run's worktree root. */
  worktreePath: string;
  /** The project's backlog folder, relative to the worktree root (e.g. "backlog"). */
  backlogDir: string;
  /**
   * Set for the verify step: file tools may then write only inside this folder (the run's evidence
   * folder, outside the worktree) and nowhere in the worktree.
   */
  verifyEvidenceDir?: string;
}

/** realpath of the deepest existing ancestor, with the not-yet-existing remainder appended. */
function realResolve(p: string): string {
  const missing: string[] = [];
  let current = path.resolve(p);
  for (;;) {
    try {
      return path.join(realpathSync(current), ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.join(current, ...missing.reverse());
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Why an edit of `target` (as the agent wrote it) is denied, or null when it is allowed. */
export function denyReasonForPath(target: string, options: GuardHookOptions): string | null {
  const root = realResolve(options.worktreePath);
  const abs = realResolve(path.resolve(root, target));
  if (!isInside(root, abs)) return DENY_OUTSIDE_WORKTREE_MESSAGE;
  if (isInside(realResolve(path.join(root, options.backlogDir)), abs)) return DENY_BACKLOG_MESSAGE;
  return null;
}

/** Why a verify-step edit of `target` is denied, or null when it lands inside the evidence folder (symlinks resolved). */
export function denyReasonForVerifyPath(target: string, worktreePath: string, evidenceDir: string): string | null {
  const abs = realResolve(path.resolve(realResolve(worktreePath), target));
  const evidence = realResolve(evidenceDir);
  if (!isInside(evidence, abs)) return DENY_VERIFY_WRITE_MESSAGE;
  if (abs === path.join(evidence, VERIFICATION_PLAN_FILE)) return DENY_VERIFY_PLAN_MESSAGE;
  return path.dirname(abs) === evidence && TEST_RUN_LOG_PATTERN.test(path.basename(abs)) ? DENY_VERIFY_TEST_LOG_MESSAGE : null;
}

const SHELL_SEPARATOR = /[;&|()`\n]/;
const SHELL_QUOTES = new Set(["'", '"']);
const SHELL_INLINE_FLAG = /^-[a-z]*c$/;
const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
const COMMAND_PREFIX_WORDS = new Set(["sudo", "env", "command", "exec", "time", "nohup", "nice", "xargs"]);
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const GIT_BINARY = /(^|\/)git$/;

/** Splits a command line into simple commands, each a list of words with quotes removed. */
function splitSimpleCommands(command: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let quote: string | null = null;
  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < command.length) word += command[(i += 1)];
      else word += ch;
    } else if (SHELL_QUOTES.has(ch)) {
      quote = ch;
      inWord = true;
    } else if (ch === "\\" && i + 1 < command.length) {
      word += command[(i += 1)];
      inWord = true;
    } else if (SHELL_SEPARATOR.test(ch)) endCommand();
    else if (/\s/.test(ch)) endWord();
    else {
      word += ch;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}

function isGitPush(words: string[]): boolean {
  let i = 0;
  while (i < words.length && (ENV_ASSIGNMENT.test(words[i]!) || COMMAND_PREFIX_WORDS.has(words[i]!))) i += 1;
  if (i >= words.length || !GIT_BINARY.test(words[i]!)) return false;
  i += 1;
  while (i < words.length && words[i]!.startsWith("-")) {
    i += GIT_OPTIONS_WITH_VALUE.has(words[i]!) ? 2 : 1;
  }
  return words[i] === "push";
}

/**
 * True when the command runs `git push`. Words are found with a small quote-aware
 * splitter, so `git commit -m "git push later"` is not flagged. The check also
 * looks inside the string argument of `sh -c`/`bash -c`.
 * Limits: it is an early warning, not a sandbox. It does not see aliases, scripts,
 * `eval`, variable expansion, command substitution inside double quotes, or a push done
 * by another program (for example `gh`), and the git binary must be named `git`.
 */
export function commandRunsGitPush(command: string): boolean {
  return splitSimpleCommands(command).some((words) => {
    if (isGitPush(words)) return true;
    const flagAt = words.findIndex((w) => SHELL_INLINE_FLAG.test(w));
    const inline = flagAt >= 0 ? words[flagAt + 1] : undefined;
    return inline !== undefined && commandRunsGitPush(inline);
  });
}

function denial(reason: string) {
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse" as const,
      permissionDecision: "deny" as const,
      permissionDecisionReason: reason,
    },
  };
}

/**
 * Early warning only. The real guard is the post-step check (checkBacklogUntouched).
 * Denies Write, Edit, MultiEdit and NotebookEdit whose target path (relative paths and
 * `..` resolved against the worktree, symlinks resolved with realpath) is outside the
 * worktree or under its backlog folder, and Bash commands that run `git push`.
 * With `verifyEvidenceDir` the file tools may write only inside that folder instead.
 * Not covered: files written by Bash commands (redirects, `sed -i`, scripts), other
 * tools, and anything the push detection cannot see (see commandRunsGitPush).
 */
export function buildGuardHook(options: GuardHookOptions): HookCallbackMatcher {
  const callback: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
    if (input.tool_name === TOOL_BASH) {
      const command = toolInput["command"];
      return typeof command === "string" && commandRunsGitPush(command) ? denial(DENY_PUSH_MESSAGE) : {};
    }
    const field = PATH_FIELD_BY_TOOL[input.tool_name];
    if (!field) return {};
    const target = toolInput[field];
    if (typeof target !== "string" || target === "") return denial(DENY_UNREADABLE_INPUT_MESSAGE);
    const reason =
      options.verifyEvidenceDir === undefined
        ? denyReasonForPath(target, options)
        : denyReasonForVerifyPath(target, options.worktreePath, options.verifyEvidenceDir);
    return reason ? denial(reason) : {};
  };
  return { matcher: GUARD_HOOK_MATCHER, hooks: [callback] };
}
