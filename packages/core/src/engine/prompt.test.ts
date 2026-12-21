import { describe, expect, it } from "vitest";
import type { TaskDetail } from "../backlog/schemas.js";
import { VERIFICATION_PLAN_FILE, VERIFY_DIFF_MAX_CHARS } from "./constants.js";
import { taskItems } from "./task-items.js";
import {
  ASK_OPERATOR_INSTRUCTION,
  buildImplementPrompt,
  buildVerifyPrompt,
  LEAVE_LIVE_DEMO_INSTRUCTION,
  NO_BACKGROUND_INSTRUCTION,
  USE_SUBAGENTS_INSTRUCTION,
  capDiff,
  devServerRestartedNote,
  type VerifyPromptInput,
} from "./prompt.js";
import type { ThreadsContext } from "./threads.js";
import { storedVerifyReportSchema, verifyReportSchema } from "./verify-report.js";

const BASE_SHA = "0123456789abcdef0123456789abcdef01234567";
const EVIDENCE_DIR = "/home/x/.factory/runs/7/evidence";

const task = {
  id: "TASK-15",
  title: "Verify step",
  description: "Prove it works",
  acceptanceCriteria: [
    { index: 1, text: "First criterion", checked: false },
    { index: 3, text: "Third criterion", checked: false },
  ],
  definitionOfDone: [{ index: 2, text: "Docs updated", checked: false }],
} as unknown as TaskDetail;

const input = (overrides: Partial<VerifyPromptInput> = {}): VerifyPromptInput => ({
  task,
  evidenceDir: EVIDENCE_DIR,
  baseSha: BASE_SHA,
  diff: "diff --git a/x b/x\n+added line",
  verificationPlan: "### Run 7 plan\n- exercise the page",
  liveCheckUsd: 2,
  ...overrides,
});

describe("buildVerifyPrompt", () => {
  it("tells the agent to submit through submit_report, within three submissions, with an immutable test log", () => {
    const prompt = buildVerifyPrompt(input({ testRun: { command: "pnpm test", exitCode: 1, log: "test-run.log" }, submissionsUsed: 1 }));
    expect(prompt).toContain("`submit_report`");
    expect(prompt).toContain("3 submissions in all");
    expect(prompt).toContain("cannot be changed, and the command is not run again");
    expect(prompt).toContain("Never change a result to get a report accepted");
    expect(prompt).toContain("Submissions already used for this step: 1 of 3");
    expect(prompt).not.toContain("structured report");
  });

  it("lists the task with the numbers the evidence step stores", () => {
    const prompt = buildVerifyPrompt(input());
    expect(prompt).toContain("Verify TASK-15: Verify step");
    expect(prompt).toContain("## Description\nProve it works");
    expect(prompt).toContain("## Acceptance criteria\n1. First criterion\n3. Third criterion");
    expect(prompt).toContain("## Definition of done\n2. Docs updated");
    for (const item of taskItems(task)) expect(prompt).toContain(`${item.number}. ${item.text}`);
  });

  it("includes the approved verification plan and the diff, and says so when there is no plan", () => {
    const prompt = buildVerifyPrompt(input());
    expect(prompt).toContain("## Verification plan\n### Run 7 plan\n- exercise the page");
    expect(prompt).not.toContain(VERIFICATION_PLAN_FILE);
    expect(buildVerifyPrompt(input({ verificationPlan: undefined }))).toContain("No approved verification plan is stored for this run");
    expect(prompt).toContain(`## Diff against the base commit ${BASE_SHA}\ndiff --git a/x b/x\n+added line`);
    expect(buildVerifyPrompt(input({ diff: "  \n" }))).toContain(`## Diff against the base commit ${BASE_SHA}\n(no changes)`);
  });

  it("states the three jobs, that every result cites an artifact, and the repo-guidance fallback", () => {
    const prompt = buildVerifyPrompt(input());
    expect(prompt).toContain("1. Prove the task's requirements were met");
    expect(prompt).toContain("2. Prove nothing else broke, and that the working agreements in the repo's CLAUDE.md and AGENTS.md");
    expect(prompt).toContain("If the repo has neither file, say so in your write-up and do not report a working-agreement check");
    expect(prompt).toContain("3. Package that proof as evidence");
    expect(prompt).toContain("A pass with neither counts as fail");
    expect(prompt).toContain("a diff hunk (file and line range at the run's commit)");
    expect(prompt).toContain("a verification skill under .claude/skills, CLAUDE.md and AGENTS.md");
    expect(prompt).toContain("set `driveGuidance.found` to false");
  });

  it("names the evidence folder as the only place to write, the unchanged worktree and the reserved names", () => {
    const prompt = buildVerifyPrompt(input());
    expect(prompt).toContain(`The evidence folder is: ${EVIDENCE_DIR}`);
    expect(prompt).toContain("file edit tools may write only there, and the worktree must not change");
    expect(prompt).not.toContain("the file edit tools are limited to the worktree");
    expect(prompt).toContain("Do not save or cite evidence.md or anything under factory/");
    expect(prompt).toContain(ASK_OPERATOR_INSTRUCTION);
  });

  it("gives the dev server URL, the test command and the project's instructions only when set", () => {
    const bare = buildVerifyPrompt(input());
    expect(bare).not.toContain("## App");
    expect(bare).not.toContain("Factory already ran");
    expect(bare).not.toContain("Project instructions");
    const full = buildVerifyPrompt(
      input({ appUrl: "http://127.0.0.1:5123/", devServerStarted: true, testRun: { command: "pnpm -r test", exitCode: 1, log: "test-run.log" }, appInstructions: "Use the verify-studio skill." }),
    );
    expect(full).toContain("It answers at http://127.0.0.1:5123/");
    expect(full).toContain("Factory already ran the project's test command in the worktree: `pnpm -r test`. It exited with code 1; the full output is in `test-run.log`");
    expect(full).toContain("Do not run the command again as the backstop");
    expect(full).toContain("`save_check` tool stays available for extra checks of your own. They do not replace factory's test run.");
    expect(full).toContain("list every failing test in `testRun.failures`");
    expect(full).toContain("`testRun.excerpt`");
    expect(full).toContain("## Project instructions for exercising the app\nUse the verify-studio skill.");
    expect(buildVerifyPrompt(input({ appUrl: "http://localhost:3000/" }))).toContain("The app is reachable at http://localhost:3000/.");
  });

  it("states the approved live-check spend, the running total, that a check skipped for cost fails, and to ask past the amount", () => {
    const prompt = buildVerifyPrompt(input({ liveCheckUsd: 3.5 }));
    expect(prompt).toContain("The operator approves spending up to $3.5 in this verify session on live checks");
    expect(prompt).toContain("You do not need to ask for this spend, and nothing else tracks it, so keep your own running total.");
    expect(prompt).toContain("Estimate the cost of each such check before you run it.");
    expect(prompt).toContain("add up to at most this amount, run all of them without asking");
    expect(prompt).toContain("Where the verification plan says a check depends on approval of its cost, this statement is that approval.");
    expect(prompt).toContain("A check skipped for cost while the total stays within this amount counts as fail.");
    expect(prompt).toContain("call the `ask_operator` tool");
  });

  it("names the base commit in full wherever it mentions the base, including the truncation note", () => {
    const prompt = buildVerifyPrompt(input());
    expect(prompt).toContain(BASE_SHA);
    const cut = buildVerifyPrompt(input({ diff: "z".repeat(VERIFY_DIFF_MAX_CHARS + 1) }));
    expect(cut).toContain(`run \`git diff ${BASE_SHA}\` for the rest`);
  });

  it("tells the agent not to change files the implementer saved, and that it may add new ones", () => {
    const prompt = buildVerifyPrompt(input());
    expect(prompt).toContain("add new files instead");
  });

  it("ends with the interruption note when given one", () => {
    expect(buildVerifyPrompt(input({ resumeNote: "NOTE" })).endsWith("\n\nNOTE")).toBe(true);
  });

  it("mentions testRun in the report instruction only when factory's test run failed", () => {
    expect(buildVerifyPrompt(input())).not.toContain("and `testRun`");
    expect(buildVerifyPrompt(input({ testRun: { command: "x", exitCode: 0, log: "test-run.log" } }))).not.toContain("and `testRun`");
    expect(buildVerifyPrompt(input({ testRun: { command: "x", exitCode: 0, log: "test-run.log" } }))).toContain("The run passed, so `testRun` needs nothing from you.");
    expect(buildVerifyPrompt(input({ testRun: { command: "x", exitCode: 3, log: "test-run.log" } }))).toContain("and `testRun`");
  });

  it("tells Verify not to change the factory test log", () => {
    expect(buildVerifyPrompt(input())).toContain("do not change a file the implementer saved or the test log factory saved (test-run.log, test-run-<n>.log)");
  });
});

describe("capDiff", () => {
  it("keeps a diff within the limit as it is", () => {
    const diff = "x".repeat(VERIFY_DIFF_MAX_CHARS);
    expect(capDiff(diff, BASE_SHA)).toBe(diff);
  });

  it("cuts a longer diff at the limit and says so", () => {
    const capped = capDiff("y".repeat(VERIFY_DIFF_MAX_CHARS + 500), BASE_SHA);
    expect(capped.startsWith("y".repeat(VERIFY_DIFF_MAX_CHARS))).toBe(true);
    expect(capped).toContain(`[diff truncated at ${VERIFY_DIFF_MAX_CHARS} of ${VERIFY_DIFF_MAX_CHARS + 500} characters`);
  });
});

describe("devServerRestartedNote", () => {
  it("names the new URL", () => {
    expect(devServerRestartedNote("http://127.0.0.1:1/")).toContain("http://127.0.0.1:1/");
  });
});

describe("verify report schema with testRun", () => {
  const base = { writeUp: "w", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] };

  it("takes a report with or without testRun, and with only the failing tests and an excerpt in it", () => {
    expect(verifyReportSchema.safeParse(base).success).toBe(true);
    expect(verifyReportSchema.safeParse({ ...base, testRun: {} }).success).toBe(true);
    expect(verifyReportSchema.safeParse({ ...base, testRun: { failures: ["a > b"], excerpt: "FAIL a > b" } }).success).toBe(true);
  });

  it("does not ask for or keep the command, exit code or transcript the agent reports", () => {
    const parsed = verifyReportSchema.parse({ ...base, testRun: { command: "c", exitCode: 0, transcript: "/tmp/t.log", failures: ["x"] } });
    expect(parsed.testRun).toEqual({ failures: ["x"] });
  });

  it("rejects a failure with an empty name", () => {
    expect(verifyReportSchema.safeParse({ ...base, testRun: { failures: [""] } }).success).toBe(false);
  });
});

describe("stored report with testRun", () => {
  const base = { writeUp: "w", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] };

  it("still reads a report whose testRun has the command, exit code and transcript", () => {
    const parsed = storedVerifyReportSchema.parse({ ...base, testRun: { command: "pnpm test", exitCode: 0, transcript: "tests.log" } });
    expect(parsed.testRun).toEqual({ command: "pnpm test", exitCode: 0, transcript: "tests.log" });
    expect(storedVerifyReportSchema.safeParse(base).success).toBe(true);
  });
});

describe("background command instruction", () => {
  it("is in the implement and verify prompts", () => {
    expect(buildImplementPrompt(task, EVIDENCE_DIR)).toContain(NO_BACKGROUND_INSTRUCTION);
    expect(buildVerifyPrompt(input())).toContain(NO_BACKGROUND_INSTRUCTION);
    expect(NO_BACKGROUND_INSTRUCTION).toContain("stop every background command");
  });
});

describe("implement turn-saving instructions", () => {
  it("tells the agent to save check output and leave live demos to the verify step", () => {
    expect(buildImplementPrompt(task, EVIDENCE_DIR)).toContain(LEAVE_LIVE_DEMO_INSTRUCTION);
    expect(buildVerifyPrompt(input())).not.toContain(LEAVE_LIVE_DEMO_INSTRUCTION);
    expect(LEAVE_LIVE_DEMO_INSTRUCTION).toContain("save their output as evidence");
    expect(LEAVE_LIVE_DEMO_INSTRUCTION).toContain("verify-factory");
    expect(LEAVE_LIVE_DEMO_INSTRUCTION).toContain("Leave live demonstrations");
    expect(LEAVE_LIVE_DEMO_INSTRUCTION).toContain("can only be checked that way");
  });

  it("tells the agent to delegate side work to subagents", () => {
    expect(buildImplementPrompt(task, EVIDENCE_DIR)).toContain(USE_SUBAGENTS_INSTRUCTION);
    expect(buildVerifyPrompt(input())).not.toContain(USE_SUBAGENTS_INSTRUCTION);
    expect(USE_SUBAGENTS_INSTRUCTION).toContain("subagents");
    expect(USE_SUBAGENTS_INSTRUCTION).toContain("planning, editing and committing");
  });
});

describe("buildVerifyPrompt with open threads", () => {
  const threads = {
    threads: [{ ref: "s7", kind: "problem", title: "AC 3 is not met", body: "Expected: x", round: 1, severity: "red", next: "fix" }],
    operator: [{ ref: "s9", kind: "note", title: "", body: "Rename the helper.", round: 2, severity: null, next: null }],
  } as unknown as ThreadsContext;

  it("lists them by id and tells verify not to restate them", () => {
    const prompt = buildVerifyPrompt(input({ threads }));
    expect(prompt).toContain("`s7` (problem, round 1, red, next: fix) AC 3 is not met");
    expect(prompt).toContain("Rename the helper.");
    expect(prompt).toContain("do not restate any of them");
  });

  it("is unchanged when nothing is open", () => {
    expect(buildVerifyPrompt(input({ threads: { threads: [], operator: [] } }))).toBe(buildVerifyPrompt(input()));
  });
});
