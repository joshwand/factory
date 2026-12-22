import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIX_SOURCE, VERIFY_FIX_EXCERPT_MAX_CHARS, VERIFY_FIX_MAX_TEST_NAMES, RESUMABLE_RUN_STATES, ASKABLE_STEP_ROLES, RUN_STATE, RUN_STATE_FOR_ROLE, STEP_ROLE } from "./constants.js";
import { buildFixPrompt, fixInputParts, fixNotesHeading, readLogTail, verifyFailureFixText, fixSummarySchema, formatFixNotes, formatMissingFixNotes } from "./fix.js";
import { LEAVE_LIVE_DEMO_INSTRUCTION, NO_BACKGROUND_INSTRUCTION, USE_SUBAGENTS_INSTRUCTION } from "./prompt.js";
import type { ThreadsContext } from "./threads.js";
import type { Statement } from "../store/store.js";
import { OPERATOR_CONFLICT_GUIDANCE_LABEL, THREAD_BODY_MAX_CHARS } from "./constants.js";
import { conflictFixText, refusedMergeFixText } from "./sync.js";
import { formatEvidenceNotes, reviewStandingLine } from "./evidence.js";

const input = { taskId: "TASK-9", title: "Do it", round: 2, evidenceDir: "/evidence/round-2" };

const statement = (over: Partial<Statement>): Statement =>
  ({ id: 1, runId: 1, ref: "s7", kind: "problem", title: "AC 3 is not met", body: "Expected: x", about: [], replyTo: [], replaces: [], next: "fix", status: null, severity: "red", proof: [], data: null, author: "review:m", stepId: 1, ordinal: 1, round: 1, at: 0, ...over }) as Statement;

describe("buildFixPrompt", () => {
  it("gives a review's statements in full to address, with the commit, notes and evidence instructions", () => {
    const body = `Expected: x. ${"long ".repeat(THREAD_BODY_MAX_CHARS)}END-OF-BODY`;
    const prompt = buildFixPrompt({ ...input, fix: { source: "review", statements: ["s7"] }, listed: [statement({ body })] });
    expect(prompt).toContain("Fix round 2 of TASK-9: Do it");
    expect(prompt).toContain("## Review to address\n### Statements to address\n#### `s7` (problem, round 1, red, next: fix) AC 3 is not met\nExpected: x.");
    expect(prompt).toContain("END-OF-BODY");
    expect(prompt).not.toContain("[cut:");
    expect(prompt).toContain("Address each statement below");
    expect(prompt).toContain("one entry in `verdicts` for each statement listed under \"Statements to address\"");
    expect(prompt).toContain("`verdicts`");
    expect(prompt).toContain("Commit your work on the current branch");
    expect(prompt).toContain("/evidence/round-2");
    expect(prompt).toContain("`changed`");
    expect(prompt).toContain("ask_operator");
    expect(prompt).toContain(NO_BACKGROUND_INSTRUCTION);
    expect(prompt).toContain(LEAVE_LIVE_DEMO_INSTRUCTION);
    expect(prompt).toContain(USE_SUBAGENTS_INSTRUCTION);
    expect(prompt).not.toContain("human reviewer");
  });

  it("takes a human comment together with the statements", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "human", statements: ["s7"], comment: "  Rename the helper.  " }, listed: [statement({})] });
    expect(prompt).toContain("## Comment from the human reviewer\nRename the helper.\n\n### Statements to address\n#### `s7`");
    expect(prompt).toContain("Address each point");
    expect(prompt).not.toContain("adversarial reviewer");
  });

  it("gives a comment alone with no statements section or verdict request", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "human", statements: [], comment: "Rename the helper." } });
    expect(prompt).toContain("## Comment from the human reviewer\nRename the helper.");
    expect(prompt).not.toContain("Statements to address");
    expect(prompt).not.toContain("one entry in `verdicts`");
  });

  it("prints an input stored before statements existed as it was", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "review", text: "## Review\nBlocking: AC 2 unmet." } });
    expect(prompt).toContain("## Review to address\n## Review\nBlocking: AC 2 unmet.");
    expect(fixInputParts({ source: "review", text: " x " })).toEqual({ statements: [], comment: "x" });
    expect(fixInputParts({ source: "review", statements: ["s1"] })).toEqual({ statements: ["s1"], comment: "" });
  });

  it("leaves a listed statement out of the open threads and shows the fix agent's earlier reply", () => {
    const other = statement({ ref: "s8", title: "Other open problem", next: "operator" });
    const declined = statement({ ref: "s9", kind: "verdict", author: "fix:m", status: "declined", body: "It is intended", replyTo: ["s8"], round: 2, severity: null, next: null });
    const prompt = buildFixPrompt({
      ...input,
      fix: { source: "review", statements: ["s7"] },
      listed: [statement({})],
      threads: { threads: [statement({}), other], operator: [], fixReplies: new Map([["s8", declined]]) },
    });
    const open = prompt.slice(prompt.indexOf("## Also open"));
    expect(open).toContain("`s8`");
    expect(open).toContain("fix agent: declined, It is intended");
    expect(prompt).not.toContain("## Open problems to fix");
  });

  it("lists the conflicted files and tells the agent to resolve them and commit the merge", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "conflict", text: conflictFixText("main", ["a.txt", "dir/b.txt"]) } });
    expect(prompt).toContain("## Merge conflict to resolve");
    expect(prompt).toContain("- a.txt\n- dir/b.txt");
    expect(prompt).toContain("`git commit --no-edit`");
    expect(prompt).toContain("`main`");
    expect(prompt).not.toContain("adversarial reviewer");
    expect(formatFixNotes(2, "conflict", "s", { changed: "a", verified: "b", left: "", evidence: "", verdicts: [] }).split("\n")[0]).toBe(
      "Fix round 2 (merge conflict), session s:",
    );
  });

  it("shows the operator's comment on a conflict round once, under its label, and none when there is no comment", () => {
    const text = refusedMergeFixText("main", ["a.txt"]);
    const withComment = buildFixPrompt({ ...input, fix: { source: "conflict", statements: [], comment: "keep both handlers" }, listed: [], threads: undefined });
    expect(withComment).toContain(`${OPERATOR_CONFLICT_GUIDANCE_LABEL}\nkeep both handlers`);
    expect(withComment.split("keep both handlers")).toHaveLength(2);
    const without = buildFixPrompt({ ...input, fix: { source: "conflict", statements: [] } });
    expect(without).not.toContain(OPERATOR_CONFLICT_GUIDANCE_LABEL);
    expect(text).toContain("was refused because of conflicts");
    expect(text).toContain("- a.txt");
    expect(buildFixPrompt({ ...input, fix: { source: "human", statements: [], comment: "plain" } })).not.toContain(OPERATOR_CONFLICT_GUIDANCE_LABEL);
  });

  it("appends the interrupted note", () => {
    expect(buildFixPrompt({ ...input, fix: { source: "review", text: "x" }, resumeNote: "NOTE" }).endsWith("\n\nNOTE")).toBe(true);
  });
});

describe("fix notes", () => {
  it("lists the round, its source and the summary fields", () => {
    const notes = formatFixNotes(2, "review", "sess-9", { changed: "a", verified: "b", left: "", evidence: "", verdicts: [] });
    expect(notes).toBe(["Fix round 2 (review), session sess-9:", "Changed: a", "Verified: b", "Left: ", "Evidence: (none saved)"].join("\n"));
    expect(formatFixNotes(3, "human", "s", { changed: "a", verified: "b", left: "c", evidence: "e", verdicts: [] }).split("\n")[0]).toBe("Fix round 3 (human comment), session s:");
  });

  it("says the summary was missing", () => {
    expect(formatMissingFixNotes(2, "review", "s", "bad json", " text ")).toBe(
      ["Fix round 2 (review), session s:", "Structured summary was missing (bad json).", "Result: text"].join("\n"),
    );
  });

  it("has no verification plan in the summary schema, and a verdicts list that stored summaries lack", () => {
    expect(Object.keys(fixSummarySchema.shape)).toEqual(["changed", "verified", "left", "evidence", "verdicts"]);
    expect(fixSummarySchema.parse({ changed: "a", verified: "b", left: "", evidence: "" }).verdicts).toEqual([]);
  });

  it("accepts addressed and declined verdicts only, and lists them in the notes", () => {
    const base = { changed: "a", verified: "b", left: "", evidence: "" };
    expect(fixSummarySchema.safeParse({ ...base, verdicts: [{ id: "s7", status: "addressed", note: "done" }] }).success).toBe(true);
    expect(fixSummarySchema.safeParse({ ...base, verdicts: [{ id: "s7", status: "confirmed", note: "" }] }).success).toBe(false);
    const notes = formatFixNotes(2, "review", "s", fixSummarySchema.parse({ ...base, verdicts: [{ id: "s7", status: "declined", note: "intended" }] }));
    expect(notes).toContain("Verdicts:\n- s7: declined, intended");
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

describe("failing test rerun fix", () => {
  const input = { command: "pnpm -r test", exitCode: 1, logPath: "/h/runs/7/evidence/tests.log" };

  it("gives the command, exit code, names, excerpt and the log path", () => {
    const text = verifyFailureFixText({ ...input, failingTests: ["a > b", "c > d"], excerpt: "FAIL a > b\nboom" });
    expect(text).toContain("Test command: pnpm -r test");
    expect(text).toContain("Exit code: 1");
    expect(text).toContain("- a > b\n- c > d");
    expect(text).toContain("boom");
    expect(text).toContain("/h/runs/7/evidence/tests.log");
  });

  it("uses the log tail and says no names were reported when the agent gave neither", () => {
    const text = verifyFailureFixText({ ...input, logTail: "last lines" });
    expect(text).toContain("reported no failing test names");
    expect(text).toContain("last lines");
  });

  it("caps the listed names and the excerpt", () => {
    const names = Array.from({ length: VERIFY_FIX_MAX_TEST_NAMES + 5 }, (_, i) => `t${i}`);
    const text = verifyFailureFixText({ ...input, failingTests: names, excerpt: "x".repeat(VERIFY_FIX_EXCERPT_MAX_CHARS * 2) });
    expect(text).toContain("and 5 more");
    expect(text).not.toContain(`t${VERIFY_FIX_MAX_TEST_NAMES}\n`);
    expect(text.length).toBeLessThan(VERIFY_FIX_EXCERPT_MAX_CHARS * 2);
  });

  it("labels the fix prompt and notes as a failed verify", () => {
    expect(buildFixPrompt({ taskId: "TASK-1", title: "T", round: 2, fix: { text: "details", source: FIX_SOURCE.verify }, evidenceDir: "/e" })).toContain("## Failing test rerun to fix");
    expect(fixNotesHeading(2, FIX_SOURCE.verify, "s1")).toBe("Fix round 2 (failed verify), session s1:");
  });

  it("reads only the end of a log, and nothing from a missing or empty one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fixlog-"));
    try {
      await writeFile(join(dir, "big.log"), `${"a".repeat(10_000)}END`);
      await writeFile(join(dir, "empty.log"), "");
      const tail = await readLogTail(join(dir, "big.log"), 100);
      expect(tail).toHaveLength(100);
      expect(tail!.endsWith("END")).toBe(true);
      expect(await readLogTail(join(dir, "empty.log"))).toBeUndefined();
      expect(await readLogTail(join(dir, "none.log"))).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("buildFixPrompt with open threads", () => {
  const threads = {
    threads: [
      { ref: "s7", kind: "problem", title: "AC 3 is not met", body: "Expected: x", round: 1, severity: "red", next: "fix" },
      { ref: "s8", kind: "choice", title: "Uses mtime", body: "", round: 1, severity: "yellow", next: null },
    ],
    operator: [{ ref: "s9", kind: "note", title: "", body: "Rename the helper.", round: 2, severity: null, next: null }],
  } as unknown as ThreadsContext;

  it("lists the open problem to fix by id next to the operator's comment, which it shows once", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "human", text: "Rename the helper." }, threads });
    expect(prompt).toContain("## Comment from the human reviewer\nRename the helper.");
    expect(prompt).toContain("## Open problems to fix\n- `s7` (problem, round 1, red, next: fix) AC 3 is not met");
    expect(prompt).toContain("## Also open\n- `s8`");
    expect(prompt.split("Rename the helper.")).toHaveLength(2);
  });

  it("lists the operator's earlier statements for a review round, and nothing when no thread is open", () => {
    const prompt = buildFixPrompt({ ...input, fix: { source: "review", text: "r" }, threads });
    expect(prompt).toContain("## What the operator said");
    expect(buildFixPrompt({ ...input, fix: { source: "review", text: "r" }, threads: { threads: [], operator: [] } })).toBe(buildFixPrompt({ ...input, fix: { source: "review", text: "r" } }));
  });
});
