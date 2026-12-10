import { describe, expect, it } from "vitest";
import type { TaskDetail } from "../backlog/schemas.js";
import { REVIEW_TOOLS, VERIFICATION_PLAN_FILE, VERIFY_DIFF_MAX_CHARS } from "./constants.js";
import { buildReviewPrompt, formatReviewNotes, formatVerifyResults, reviewReportSchema } from "./review.js";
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
    expect(formatReviewNotes(5, "opus", { review: "r", blocking: true, summary: " Bad. " })).toBe("Review of run 5 by opus: blocks merging\nBad.");
    expect(formatReviewNotes(5, "opus", { review: "r", blocking: false, summary: "Fine." })).toBe(
      "Review of run 5 by opus: nothing blocks merging\nFine.",
    );
  });
});
