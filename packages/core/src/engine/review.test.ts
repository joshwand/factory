import { z } from "zod";
import { describe, expect, it } from "vitest";
import type { TaskDetail } from "../backlog/schemas.js";
import { REVIEW_TOOLS, VERIFICATION_PLAN_FILE, VERIFY_DIFF_MAX_CHARS } from "./constants.js";
import { buildReviewPrompt, formatReviewNotes, formatVerifyResults, PROBLEM_GROUPS, reviewReportSchema } from "./review.js";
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
    expect(prompt).toContain("`blocking`");
  });

  it("asks for problems and decisions in the page's shape and for disagreements with verify, and no per-criterion verdict", () => {
    for (const word of ["`problems`", "`decisions`", "proposed fix", "wrong or missing", "unobserved or weakly checked", "\"not asked for\""]) expect(prompt).toContain(word);
    expect(prompt).toContain("Where you disagree with the verify report");
    expect(prompt).toContain("do not give a verdict for each one");
    expect(prompt).not.toContain("Say which are met");
    expect(prompt).toContain("repeats every problem from the problems list in full");
    expect(JSON.stringify(z.toJSONSchema(reviewReportSchema, { target: "draft-7" }))).toContain("including every problem in the problems list in full");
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
    const text = formatVerifyResults({ writeUp: "w", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] });
    expect(text).toContain("No test rerun was reported.");
    expect(text).toContain("- (none)");
  });
});

const problem = {
  title: "The review prompt still asks for a verdict per criterion",
  severity: "yellow",
  group: "incomplete",
  requirements: ["AC2: prompt"],
  expected: "No per-criterion verdict",
  actual: "The prompt asks for one",
  comments: "",
  proposedFix: "Remove the request",
};
const decision = { text: "Kept the markdown review field", severity: "green", requirement: "not asked for", context: "Other code reads it" };

describe("reviewReportSchema problems and decisions", () => {
  const base = { review: "r", blocking: false, summary: "s" };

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
  it("needs a markdown review, a boolean flag and a summary", () => {
    expect(reviewReportSchema.safeParse({ review: "r", blocking: false, summary: "s" }).success).toBe(true);
    expect(reviewReportSchema.safeParse({ review: "r", blocking: "no", summary: "s" }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ review: "", blocking: true, summary: "s" }).success).toBe(false);
    expect(reviewReportSchema.safeParse({ review: "r", blocking: true }).success).toBe(false);
  });
});

describe("formatReviewNotes", () => {
  it("leads with the flag and the model, then the summary", () => {
    expect(formatReviewNotes(5, "opus", { problems: [], decisions: [], review: "r", blocking: true, summary: " Bad. " })).toBe("Review of run 5 by opus: blocks merging\nBad.");
    expect(formatReviewNotes(5, "opus", { problems: [], decisions: [], review: "r", blocking: false, summary: "Fine." })).toBe(
      "Review of run 5 by opus: nothing blocks merging\nFine.",
    );
  });
});

it("directs the reviewer to the round evidence outside the checkout", () => {
  const prompt = buildReviewPrompt({ task, baseSha: BASE_SHA, diff: "", verifyReport, evidenceDir: "/scratch/runs/1/evidence/round-2" });
  expect(prompt).toContain("/scratch/runs/1/evidence/round-2");
  expect(prompt).toContain("outside the worktree");
});
