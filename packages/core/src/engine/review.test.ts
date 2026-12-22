import { z } from "zod";
import { describe, expect, it } from "vitest";
import type { TaskDetail } from "../backlog/schemas.js";
import { REVIEW_TOOLS, VERIFICATION_PLAN_FILE, VERIFY_DIFF_MAX_CHARS } from "./constants.js";
import { buildReviewPrompt, formatReviewNotes, formatVerifyResults, PROBLEM_GROUPS, reviewReportSchema, storedReviewReportSchema } from "./review.js";
import { REVIEW_NEXT_VALUES } from "./constants.js";
import type { Statement } from "../store/store.js";
import type { VerifyReport } from "./verify-report.js";

const BASE_SHA = "0123456789abcdef0123456789abcdef01234567";

const task = {
  id: "TASK-12",
  title: "Review step",
  description: "Adversarial review",
  acceptanceCriteria: [
    { index: 1, text: "First criterion", checked: false },
    { index: 3, text: "Third criterion", checked: false },
  ],
  definitionOfDone: [{ index: 2, text: "Docs updated", checked: false }],
} as unknown as TaskDetail;

const verifyReport: VerifyReport = {
  writeUp: "Verified by running the suite.",
  driveGuidance: { found: true, source: "CLAUDE.md" },
  walkthrough: [],
  stepVerdicts: [],
  decisions: [],
  criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "it passes", artifacts: ["a.log"], note: "worked" }],
  checks: [{ name: "regression", status: "fail", method: "observed", proof: "", artifacts: [], note: "broke the board" }],
  testRun: { command: "pnpm test", exitCode: 0, transcript: "t.log" },
};

describe("buildReviewPrompt", () => {
  const prompt = buildReviewPrompt({ task, baseSha: BASE_SHA, diff: "diff --git a/x b/x\n+added line\n", verifyReport, verificationPlan: "### Run 7 plan\n- exercise the page" });

  it("carries the task, numbered as the task numbers it, and the plan", () => {
    expect(prompt).toContain("Review TASK-12: Review step");
    expect(prompt).toContain("1. First criterion");
    expect(prompt).toContain("3. Third criterion");
    expect(prompt).toContain("Docs updated");
    expect(prompt).toContain("exercise the page");
    expect(prompt).not.toContain(VERIFICATION_PLAN_FILE);
  });

  it("carries the diff against base and the verify results", () => {
    expect(prompt).toContain(`Diff against the base commit ${BASE_SHA}`);
    expect(prompt).toContain("+added line");
    expect(prompt).toContain("Verified by running the suite.");
    expect(prompt).toContain("Acceptance criterion 1: pass, method test. worked");
    expect(prompt).toContain("regression: fail, method observed. broke the board");
    expect(prompt).toContain("`pnpm test` exited 0");
  });

  it("tells the reviewer to check CLAUDE.md, AGENTS.md and the definition of done, call out unrequested changes and note what the plan missed", () => {
    expect(prompt).toContain("CLAUDE.md and AGENTS.md");
    expect(prompt).toContain("definition of done");
    expect(prompt).toContain("did not ask for");
    expect(prompt).toContain("verification plan missed");
    expect(prompt).not.toContain("`blocking`");
  });

  it("explains each value of next, with a criterion only the operator can close as the example for operator", () => {
    for (const value of REVIEW_NEXT_VALUES) expect(prompt).toContain(`\`${value}\``);
    expect(prompt).toContain("the operator must confirm the wording in the task");
    expect(prompt).toContain("the operator's own machine");
    expect(prompt).toContain("\"fix this, or confirm it is intended\" is addressed to fix");
    expect(prompt).toContain("only for a red problem addressed to fix");
  });

  it("asks for problems and decisions in the page's shape and for disagreements with verify, and no per-criterion verdict", () => {
    for (const word of ["`problems`", "`decisions`", "proposed fix", "wrong or missing", "unobserved or weakly checked", "\"not asked for\""]) expect(prompt).toContain(word);
    expect(prompt).toContain("Where you disagree with the verify report");
    expect(prompt).toContain("do not give a verdict for each one");
    expect(prompt).not.toContain("Say which are met");
    expect(prompt).toContain("repeats only this round's new problems");
    expect(JSON.stringify(z.toJSONSchema(reviewReportSchema, { target: "draft-7" }))).toContain("Do not restate a problem or choice the prompt listed");
  });

  it("says so when there is no diff, no verify report or no plan", () => {
    const bare = buildReviewPrompt({ task, baseSha: BASE_SHA, diff: "  \n" });
    expect(bare).toContain("(no changes)");
    expect(bare).toContain("No valid verify report was saved");
    expect(bare).toContain("No approved verification plan is stored for this run");
  });

  it("cuts a very long diff and says how to see the rest", () => {
    const long = buildReviewPrompt({ task, baseSha: BASE_SHA, diff: "x".repeat(VERIFY_DIFF_MAX_CHARS + 10) });
    expect(long).toContain("[diff truncated");
  });

  it("names no write-capable tool the reviewer is given", () => {
    for (const tool of REVIEW_TOOLS) expect(["Bash", "Edit", "Write", "NotebookEdit", "MultiEdit", "Task", "Agent"]).not.toContain(tool);
  });
});

describe("formatVerifyResults", () => {
  it("lists a missing test rerun and empty checks", () => {
    const text = formatVerifyResults({ writeUp: "w", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], stepVerdicts: [], decisions: [], criteria: [], checks: [] });
    expect(text).toContain("No test rerun was reported.");
    expect(text).toContain("- (none)");
  });
});

const problem = {
  title: "The review prompt still asks for a verdict per criterion",
  severity: "yellow",
  group: "incomplete",
  next: "fix",
  requirements: ["AC2: prompt"],
  expected: "No per-criterion verdict",
  actual: "The prompt asks for one",
  comments: "",
  proposedFix: "Remove the request",
};
const decision = { text: "Kept the markdown review field", severity: "green", requirement: "not asked for", context: "Other code reads it" };

describe("reviewReportSchema problems and decisions", () => {
  const base = { review: "r", summary: "s" };

  it("accepts problems and decisions in the page's shape", () => {
    const parsed = reviewReportSchema.parse({ ...base, problems: [problem, { ...problem, requirements: [], expected: "" }], decisions: [decision] });
    expect(parsed.problems).toHaveLength(2);
    expect(parsed.problems[1]?.requirements).toEqual([]);
    expect(parsed.decisions[0]?.requirement).toBe("not asked for");
  });

  it("reads a report stored before problems and decisions existed, with both empty", () => {
    const parsed = reviewReportSchema.parse(base);
    expect(parsed.problems).toEqual([]);
    expect(parsed.decisions).toEqual([]);
  });

  it("needs next on each problem and accepts the five values only", () => {
    for (const next of REVIEW_NEXT_VALUES) expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, next }] }).success).toBe(true);
    expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, next: "someone" }] }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, next: undefined }] }).success).toBe(false);
  });

  it("has no blocking flag, and describes every next value for the agent", () => {
    expect(Object.keys(reviewReportSchema.shape)).not.toContain("blocking");
    const shape = JSON.stringify(z.toJSONSchema(reviewReportSchema, { target: "draft-7" }));
    for (const value of REVIEW_NEXT_VALUES) expect(shape).toContain(value);
  });

  it("reads a review stored before next existed, with its blocking flag", () => {
    const { next: _next, ...old } = problem;
    const parsed = storedReviewReportSchema.parse({ ...base, blocking: true, problems: [old] });
    expect(parsed.blocking).toBe(true);
    expect(parsed.problems[0]?.next).toBeUndefined();
    expect(storedReviewReportSchema.safeParse({ ...base, problems: [{ ...old, next: "operator" }] }).success).toBe(true);
  });

  it("rejects a bad severity or group, and a problem with no title or proposed fix", () => {
    expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, severity: "orange" }] }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, group: "other" }] }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, title: "" }] }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ ...base, problems: [{ ...problem, proposedFix: undefined }] }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ ...base, decisions: [{ ...decision, severity: "blue" }] }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ ...base, decisions: [{ ...decision, requirement: "" }] }).success).toBe(false);
  });
});

describe("reviewReportSchema as JSON schema", () => {
  it("gives the SDK the problems and decisions fields with their enums", () => {
    const shape = JSON.stringify(z.toJSONSchema(reviewReportSchema, { target: "draft-7" }));
    for (const word of ["problems", "decisions", "proposedFix", "requirements", "context", ...PROBLEM_GROUPS, "red", "yellow", "green"]) expect(shape).toContain(word);
  });
});

describe("reviewReportSchema", () => {
  it("needs a markdown review and a summary", () => {
    expect(reviewReportSchema.safeParse({ review: "r", summary: "s" }).success).toBe(true);
    expect(reviewReportSchema.safeParse({ review: "", summary: "s" }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ review: "r" }).success).toBe(false);
  });
});

describe("formatReviewNotes", () => {
  it("leads with whether it blocks merging and the model, then the summary", () => {
    expect(formatReviewNotes(5, "opus", { summary: " Bad. " }, true)).toBe("Review of run 5 by opus: blocks merging\nBad.");
    expect(formatReviewNotes(5, "opus", { summary: "Fine." }, false)).toBe(
      "Review of run 5 by opus: nothing blocks merging\nFine.",
    );
  });
});

describe("review prompt with open threads", () => {
  const p = { id: 1, runId: 1, ref: "s7", kind: "problem", title: "AC 3 is not met", body: "Expected: x", about: [], replyTo: [], replaces: [], next: "fix", status: null, severity: "red", proof: [], data: null, author: "review:m", stepId: 1, ordinal: 1, round: 1, at: 0 } as unknown as Statement;
  const note = { ...p, ref: "s9", kind: "note", title: "Operator send-back, round 2", body: "Rename the helper.", author: "operator", round: 2, next: null, severity: null } as unknown as Statement;
  const base = { task, baseSha: BASE_SHA, diff: "d", verifyReport };

  it("lists the open problems and the operator's statements and says to answer by id, and has no previous-review section", () => {
    const prompt = buildReviewPrompt({ ...base, threads: { threads: [p], operator: [note] } });
    expect(prompt).toContain("`s7` (problem, round 1, red, next: fix) AC 3 is not met");
    expect(prompt).toContain("Rename the helper.");
    expect(prompt).toContain("`threadVerdicts`");
    expect(prompt).toContain("Do not restate a listed problem");
    expect(prompt).not.toContain("Previous review");
  });

  it("adds nothing when no thread is open", () => {
    expect(buildReviewPrompt({ ...base, threads: { threads: [], operator: [] } })).toBe(buildReviewPrompt(base));
  });

  it("parses a report with thread verdicts and one without", () => {
    const report = { review: "r", summary: "s" };
    expect(reviewReportSchema.parse(report).threadVerdicts).toEqual([]);
    expect(reviewReportSchema.safeParse({ ...report, threadVerdicts: [{ id: "s7", status: "confirmed", note: "fixed" }] }).success).toBe(true);
    expect(reviewReportSchema.safeParse({ ...report, threadVerdicts: [{ id: "s7", status: "approved while open", note: "" }] }).success).toBe(false);
  });
});

describe("replacing and withdrawing in the review's report and prompt", () => {
  const base = { review: "r", blocking: false, summary: "s" };
  const threads = { threads: [{ id: 1, runId: 1, ref: "s7", kind: "problem", title: "AC 3 is not met", body: "", about: [], replyTo: [], replaces: [], next: "fix", status: null, severity: "red", proof: [], data: null, author: "review:m", stepId: 1, ordinal: 1, round: 1, at: 0 } as unknown as Statement], operator: [] };

  it("accepts replaces on a problem and a decision, and withdrawn as a thread status", () => {
    const parsed = reviewReportSchema.parse({
      ...base,
      problems: [{ ...problem, replaces: ["s7"] }],
      decisions: [{ ...decision, replaces: ["s8"] }],
      threadVerdicts: [{ id: "s9", status: "withdrawn", note: "mine, and wrong" }],
    });
    expect(parsed.problems[0]!.replaces).toEqual(["s7"]);
    expect(parsed.decisions[0]!.replaces).toEqual(["s8"]);
    expect(parsed.threadVerdicts[0]!.status).toBe("withdrawn");
  });

  it("still reads a stored report with no replaces", () => {
    expect(reviewReportSchema.safeParse({ ...base, problems: [problem], decisions: [decision] }).success).toBe(true);
  });

  it("has no replaces field on a thread verdict, so a reply cannot replace what it answers", () => {
    const parsed = reviewReportSchema.parse({ ...base, threadVerdicts: [{ id: "s7", status: "confirmed", note: "n", replaces: ["s7"] }] });
    expect(parsed.threadVerdicts[0]).not.toHaveProperty("replaces");
  });

  it("tells the reviewer to replace to change, split or merge a problem, and that only its own can be replaced", () => {
    const prompt = buildReviewPrompt({ task, baseSha: BASE_SHA, diff: "d", verifyReport, threads });
    expect(prompt).toContain("change the severity or wording of a listed problem, write a new problem in `problems` whose `replaces` lists the old id");
    expect(prompt).toContain("to split one, write several that each replace the old id");
    expect(prompt).toContain("to merge, write one that replaces all the old ids");
    expect(prompt).toContain("Give no `threadVerdicts` entry for an id you replace");
    expect(prompt).toContain("only problems and choices you wrote yourself");
    expect(prompt).toContain("`withdrawn`");
    expect(prompt).toContain("Use an id only from the list above");
  });
});

it("directs the reviewer to the round evidence outside the checkout", () => {
  const prompt = buildReviewPrompt({ task, baseSha: BASE_SHA, diff: "", verifyReport, evidenceDir: "/scratch/runs/1/evidence/round-2" });
  expect(prompt).toContain("/scratch/runs/1/evidence/round-2");
  expect(prompt).toContain("outside the worktree");
});
