import { describe, expect, it } from "vitest";
import type { Statement } from "../store/store.js";
import { THREAD_BODY_MAX_CHARS } from "./constants.js";
import { openThreads, operatorStatements, problemIdentity, threadsBlock, threadsPromptSection } from "./threads.js";

let counter = 0;
const row = (over: Partial<Statement> & Pick<Statement, "kind" | "author">): Statement => {
  counter += 1;
  return { id: counter, runId: 1, ref: `s${counter}`, title: "", body: "", about: [], replyTo: [], replaces: [], next: null, status: null, severity: null, proof: [], data: null, stepId: null, ordinal: 1, round: 1, at: 0, ...over } as Statement;
};
const problem = (over: Partial<Statement> = {}) => row({ kind: "problem", author: "review:m", title: "A problem", severity: "red", next: "fix", ...over });
const choice = (over: Partial<Statement> = {}) => row({ kind: "choice", author: "verify:m", title: "A choice", severity: "yellow", ...over });
const verdict = (ref: string, status: string, round: number, author = "review:m") => row({ kind: "verdict", author, replyTo: [ref], status, round });

describe("openThreads", () => {
  it("lists a problem and a choice raised in round 1 when round 2 starts", () => {
    const p = problem();
    const c = choice();
    expect(openThreads([p, c], { raisedBefore: 2, throughRound: 2 }).map((s) => s.ref)).toEqual([p.ref, c.ref]);
  });

  it("does not list what was raised in the round itself or later", () => {
    const p = problem({ round: 2 });
    expect(openThreads([p], { raisedBefore: 2, throughRound: 2 })).toEqual([]);
  });

  it("closes a thread with a confirmed verdict, for a problem and for a choice", () => {
    const p = problem();
    const c = choice();
    expect(openThreads([p, c, verdict(p.ref, "confirmed", 2), verdict(c.ref, "confirmed", 2)], { raisedBefore: 3, throughRound: 3 })).toEqual([]);
  });

  it("keeps a thread open after partly addressed or not addressed", () => {
    const p = problem();
    const c = choice();
    const rows = [p, c, verdict(p.ref, "partly addressed", 2), verdict(c.ref, "not addressed", 2)];
    expect(openThreads(rows, { raisedBefore: 3, throughRound: 3 }).map((s) => s.ref)).toEqual([p.ref, c.ref]);
  });

  it("reopens a closed thread when a later verdict says not addressed", () => {
    const p = problem();
    const rows = [p, verdict(p.ref, "confirmed", 2), verdict(p.ref, "not addressed", 3)];
    expect(openThreads(rows, { raisedBefore: 4, throughRound: 4 }).map((s) => s.ref)).toEqual([p.ref]);
    expect(openThreads(rows, { raisedBefore: 4, throughRound: 2 })).toEqual([]);
  });

  it("closes a thread the operator approved while it was open", () => {
    const p = problem();
    expect(openThreads([p, verdict(p.ref, "approved while open", 2, "operator")])).toEqual([]);
  });

  it("ignores verdicts on shoulds and verdicts with other statuses", () => {
    const p = problem();
    expect(openThreads([p, verdict(p.ref, "pass", 2)], { raisedBefore: 3 })).toHaveLength(1);
  });

  it("returns nothing for a run with no statements", () => {
    expect(openThreads([])).toEqual([]);
  });
});

describe("operatorStatements", () => {
  it("lists only the operator's notes", () => {
    const note = row({ kind: "note", author: "operator", round: 2 });
    const rows = [row({ kind: "note", author: "verify:m" }), problem(), note];
    expect(operatorStatements(rows)).toEqual([note]);
  });
});

describe("threadsPromptSection", () => {
  it("shows each thread with id, round, severity, next, title and body, then the operator's statements", () => {
    const p = problem({ title: "AC 3 is not met", body: "Expected: x" });
    const note = row({ kind: "note", author: "operator", round: 2, title: "Operator send-back, round 2", body: "Rename the helper." });
    const text = threadsPromptSection({ threads: [p], operator: [note] });
    expect(text).toContain(`\`${p.ref}\` (problem, round 1, red, next: fix) AC 3 is not met`);
    expect(text).toContain("Expected: x");
    expect(text).toContain("Rename the helper.");
    expect(text.indexOf(p.ref)).toBeLessThan(text.indexOf("Rename the helper."));
    // The operator's statements carry no id, so a reviewer has nothing to answer.
    expect(text).toContain("- Round 2:");
    expect(text).not.toContain(`\`${note.ref}\``);
  });

  it("cuts a long body", () => {
    const text = threadsPromptSection({ threads: [problem({ body: "x".repeat(THREAD_BODY_MAX_CHARS + 50) })], operator: [] });
    expect(text).toContain("[cut: 50 more characters]");
  });

  it("splits what is addressed to fix from the rest and can leave out one round of the operator's text", () => {
    const toFix = problem({ title: "To fix" });
    const other = choice({ title: "Other" });
    const n1 = row({ kind: "note", author: "operator", round: 2, body: "this round" });
    const n2 = row({ kind: "note", author: "operator", round: 3, body: "later round" });
    const text = threadsPromptSection({ threads: [toFix, other], operator: [n1, n2] }, { splitFix: true, skipOperatorRound: 3 });
    expect(text).toContain("## Open problems to fix");
    expect(text).toContain("## Also open");
    expect(text).toContain("this round");
    expect(text).not.toContain("later round");
  });

  it("is empty when there is nothing to list", () => {
    expect(threadsPromptSection({ threads: [], operator: [] })).toBe("");
    expect(threadsBlock({ threads: [], operator: [] }, "instruction")).toEqual([]);
    expect(threadsBlock(undefined, "instruction")).toEqual([]);
  });
});

describe("problemIdentity", () => {
  it("matches on title and subject, not on the body", () => {
    expect(problemIdentity({ title: "AC 3 is not met", data: { requirements: ["AC 3: x"] } })).toBe(problemIdentity({ title: "AC 3 is not met", data: { requirements: ["AC 3: x"] } }));
    expect(problemIdentity({ title: "T", data: { requirements: ["AC 1"] } })).not.toBe(problemIdentity({ title: "T", data: { requirements: ["AC 2"] } }));
    expect(problemIdentity({ title: "T", data: { check: "lint" } })).not.toBe(problemIdentity({ title: "T", data: { source: "ac", number: 1 } }));
  });
});

describe("openThreads with replacements and withdrawals", () => {
  it("closes a replaced problem and lists its replacement", () => {
    const old = problem();
    const next = problem({ round: 2, replaces: [old.ref], severity: "yellow" });
    expect(openThreads([old, next], { raisedBefore: 3, throughRound: 3 }).map((s) => s.ref)).toEqual([next.ref]);
  });

  it("does not count a replacement written after throughRound", () => {
    const old = problem();
    const next = problem({ round: 3, replaces: [old.ref] });
    expect(openThreads([old, next], { raisedBefore: 4, throughRound: 2 }).map((s) => s.ref)).toEqual([old.ref, next.ref]);
  });

  it("closes a replaced choice", () => {
    const old = choice({ author: "review:m" });
    const next = choice({ author: "review:m", round: 2, replaces: [old.ref] });
    expect(openThreads([old, next], { raisedBefore: 3, throughRound: 3 }).map((s) => s.ref)).toEqual([next.ref]);
  });

  it("keeps both problems of a split open and drops the one they replace", () => {
    const old = problem();
    const a = problem({ round: 2, replaces: [old.ref] });
    const b = problem({ round: 2, replaces: [old.ref] });
    expect(openThreads([old, a, b], { raisedBefore: 3, throughRound: 3 }).map((s) => s.ref)).toEqual([a.ref, b.ref]);
  });

  it("keeps only the merged problem open", () => {
    const a = problem();
    const b = problem();
    const merged = problem({ round: 2, replaces: [a.ref, b.ref] });
    expect(openThreads([a, b, merged], { raisedBefore: 3, throughRound: 3 }).map((s) => s.ref)).toEqual([merged.ref]);
  });

  it("keeps a withdrawn problem closed after a later not addressed", () => {
    const p = problem();
    expect(openThreads([p, verdict(p.ref, "withdrawn", 2), verdict(p.ref, "not addressed", 3)], { raisedBefore: 4, throughRound: 4 })).toEqual([]);
  });

  it("points a row's about at what replaced the statement it names", () => {
    const should1 = row({ kind: "should", author: "factory" });
    const should2 = row({ kind: "should", author: "operator", round: 2, replaces: [should1.ref] });
    const should3 = row({ kind: "should", author: "operator", round: 3, replaces: [should2.ref] });
    const p = problem({ about: [{ type: "statement", ref: should1.ref }] });
    const [open] = openThreads([should1, should2, should3, p], { raisedBefore: 4, throughRound: 4 });
    expect(open!.about).toEqual([{ type: "statement", ref: should3.ref }]);
  });
});
