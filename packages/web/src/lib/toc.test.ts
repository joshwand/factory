import { describe, expect, it } from "vitest";
import { buildToc, sectionId, type TocInput } from "./toc.js";

const base: TocInput = { planHeading: null, openQuestionCount: 0, hasRun: false, isArtifact: false, hasSubtasksSection: false, detail: "detail", hasReferences: false, hasClosedQuestions: false };
const labels = (over: Partial<TocInput>): string[] => buildToc({ ...base, ...over }).map((e) => e.label);

describe("sectionId", () => {
  it("makes a lowercase dashed id", () => {
    expect(sectionId("Definition of done")).toBe("section-definition-of-done");
    expect(sectionId("Plan to approve")).toBe("section-plan-to-approve");
  });
});

describe("buildToc", () => {
  it("lists only the task sections when there is no run", () => {
    expect(labels({})).toEqual(["Run", "Description", "Acceptance criteria", "Definition of done"]);
  });
  it("lists every section of a run in page order", () => {
    expect(labels({ hasRun: true, planHeading: "Plan to approve", openQuestionCount: 2, hasSubtasksSection: true, hasReferences: true, hasClosedQuestions: true })).toEqual([
      "Run", "Plan to approve", "Questions from the agent", "Evidence", "Subtasks", "Description", "Acceptance criteria", "Definition of done", "References", "Steps", "Questions", "Decisions", "Diff",
    ]);
  });
  it("words the open-questions entry by count and omits it when none are open", () => {
    expect(labels({ openQuestionCount: 1 })).toContain("Question from the agent");
    expect(labels({ openQuestionCount: 0 })).not.toContain("Question from the agent");
  });
  it("names the artifact view's section Artifact", () => {
    expect(labels({ hasRun: true, isArtifact: true })).toContain("Artifact");
    expect(labels({ hasRun: true, isArtifact: true })).not.toContain("Evidence");
  });
  it("shows Task detail alone when the detail could not be read", () => {
    expect(labels({ detail: "error" })).toEqual(["Run", "Task detail"]);
  });
});
