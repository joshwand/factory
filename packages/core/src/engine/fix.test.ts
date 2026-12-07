import { describe, expect, it } from "vitest";
import { RESUMABLE_RUN_STATES, ASKABLE_STEP_ROLES, RUN_STATE, RUN_STATE_FOR_ROLE, STEP_ROLE } from "./constants.js";
import { buildFixPrompt, fixSummarySchema, formatFixNotes, formatMissingFixNotes } from "./fix.js";
import { LEAVE_LIVE_DEMO_INSTRUCTION, NO_BACKGROUND_INSTRUCTION, USE_SUBAGENTS_INSTRUCTION } from "./prompt.js";
import { conflictFixText } from "./sync.js";
import { formatEvidenceNotes, reviewStandingLine } from "./evidence.js";

const input = { taskId: "TASK-9", title: "Do it", round: 2, evidenceDir: "/evidence/round-2" };

describe("buildFixPrompt", () => {
  it("gives a review as the text to address, with the commit, notes and evidence instructions", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "review", text: "## Review\nBlocking: AC 2 unmet." } });
    expect(prompt).toContain("Fix round 2 of TASK-9: Do it");
    expect(prompt).toContain("## Review to address\n## Review\nBlocking: AC 2 unmet.");
    expect(prompt).toContain("Address each blocking finding");
    expect(prompt).toContain("Commit your work on the current branch");
    expect(prompt).toContain("/evidence/round-2");
    expect(prompt).toContain("`changed`");
    expect(prompt).toContain("ask_operator");
    expect(prompt).toContain(NO_BACKGROUND_INSTRUCTION);
    expect(prompt).toContain(LEAVE_LIVE_DEMO_INSTRUCTION);
    expect(prompt).toContain(USE_SUBAGENTS_INSTRUCTION);
    expect(prompt).not.toContain("human reviewer");
  });

  it("takes a human comment through the same input", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "human", text: "  Rename the helper.  " } });
    expect(prompt).toContain("## Comment from the human reviewer\nRename the helper.");
    expect(prompt).toContain("Address each point");
    expect(prompt).not.toContain("adversarial reviewer");
  });

  it("lists the conflicted files and tells the agent to resolve them and commit the merge", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "conflict", text: conflictFixText("main", ["a.txt", "dir/b.txt"]) } });
    expect(prompt).toContain("## Merge conflict to resolve");
    expect(prompt).toContain("- a.txt\n- dir/b.txt");
    expect(prompt).toContain("`git commit --no-edit`");
    expect(prompt).toContain("`main`");
    expect(prompt).not.toContain("adversarial reviewer");
    expect(formatFixNotes(2, "conflict", "s", { changed: "a", verified: "b", left: "", evidence: "" }).split("\n")[0]).toBe(
      "Fix round 2 (merge conflict), session s:",
    );
  });

  it("appends the interrupted note", () => {
    expect(buildFixPrompt({ ...input, fix: { source: "review", text: "x" }, resumeNote: "NOTE" }).endsWith("\n\nNOTE")).toBe(true);
  });
});

describe("fix notes", () => {
  it("lists the round, its source and the summary fields", () => {
    const notes = formatFixNotes(2, "review", "sess-9", { changed: "a", verified: "b", left: "", evidence: "" });
    expect(notes).toBe(["Fix round 2 (review), session sess-9:", "Changed: a", "Verified: b", "Left: ", "Evidence: (none saved)"].join("\n"));
    expect(formatFixNotes(3, "human", "s", { changed: "a", verified: "b", left: "c", evidence: "e" }).split("\n")[0]).toBe("Fix round 3 (human comment), session s:");
  });

  it("says the summary was missing", () => {
    expect(formatMissingFixNotes(2, "review", "s", "bad json", " text ")).toBe(
      ["Fix round 2 (review), session s:", "Structured summary was missing (bad json).", "Result: text"].join("\n"),
    );
  });

  it("has no verification plan in the summary schema", () => {
    expect(Object.keys(fixSummarySchema.shape)).toEqual(["changed", "verified", "left", "evidence"]);
  });
});

describe("fix state wiring", () => {
  it("treats fix as a resumable run state and an askable step with its own run state", () => {
    expect(RESUMABLE_RUN_STATES).toContain(RUN_STATE.fix);
    expect(ASKABLE_STEP_ROLES).toContain(STEP_ROLE.fix);
    expect(RUN_STATE_FOR_ROLE[STEP_ROLE.fix]).toBe(RUN_STATE.fix);
  });

  it("treats sync as a resumable run state", () => {
    expect(RESUMABLE_RUN_STATES).toContain(RUN_STATE.sync);
  });
});

describe("review standing", () => {
  it("reads differently for no fix rounds, used-up rounds and a clean review", () => {
    expect(reviewStandingLine({ blocking: true, fixRounds: 0 })).toContain("turned off");
    expect(reviewStandingLine({ blocking: true, fixRounds: 1 })).toBe("The review still blocks merging after 1 automatic fix round.");
    expect(reviewStandingLine({ blocking: true, fixRounds: 3 })).toBe("The review still blocks merging after 3 automatic fix rounds.");
    expect(reviewStandingLine({ blocking: false, fixRounds: 0 })).toBe("The review found nothing that blocks merging.");
  });

  it("adds the final review to the notes only when it still blocks", () => {
    const base = { results: [], verify: "ran" as const, webPort: 1, projectSlug: "p", taskId: "TASK-1", runId: 3 };
    const blocking = formatEvidenceNotes({ ...base, review: { blocking: true, markdown: "## Review\nBad.", fixRounds: 2 } });
    expect(blocking).toContain("still blocks merging after 2 automatic fix rounds.\nFinal review:\n## Review\nBad.\nRun page:");
    const clean = formatEvidenceNotes({ ...base, review: { blocking: false, markdown: "Fine.", fixRounds: 0 } });
    expect(clean).not.toContain("Final review");
    expect(clean).not.toContain("merging");
  });
});
