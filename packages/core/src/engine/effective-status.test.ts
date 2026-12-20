import { describe, expect, it } from "vitest";
import type { Statement } from "../store/store.js";
import { effectiveStatuses } from "./effective-status.js";
import { passedItemNumbersFromStatements } from "./merge.js";

let counter = 0;
/** A statement with the fields the rules read; refs are `t1`, `t2`, ... unless given. */
const row = (over: Partial<Statement> & Pick<Statement, "kind" | "author">): Statement => {
  counter += 1;
  return { id: counter, runId: 1, ref: `t${counter}`, title: "", body: "", about: [], replyTo: [], replaces: [], next: null, status: null, severity: null, proof: [], data: null, stepId: null, ordinal: 1, round: 1, at: 0, ...over } as Statement;
};
const should = (ref: string, number: number, text: string, round = 1) => row({ kind: "should", author: "factory", ref, title: text, round, data: { source: "ac", number } });
const verdict = (author: string, replyTo: string[], status: string, round = 1, ref?: string) => row({ kind: "verdict", author, replyTo, status, round, ...(ref ? { ref } : {}) });

describe("effectiveStatuses", () => {
  it("is verify's verdict on the should", () => {
    const rows = [should("s1", 1, "one"), verdict("verify:m", ["s1"], "pass")];
    expect(effectiveStatuses(rows, 1)).toEqual([{ should: "s1", status: "pass", verdict: rows[1]!.ref }]);
  });

  it("is not met when factory disagrees with a pass, citing factory's verdict", () => {
    const rows = [should("s1", 1, "one"), verdict("verify:m", ["s1"], "pass"), verdict("factory", ["s1"], "fail", 1, "f1")];
    expect(effectiveStatuses(rows, 1)).toEqual([{ should: "s1", status: "not met", verdict: "f1" }]);
  });

  it("is not met when review disagrees with a pass, whether its verdict replies to the should or to verify's verdict", () => {
    const verify = verdict("verify:m", ["s1"], "pass", 1, "v1");
    expect(effectiveStatuses([should("s1", 1, "one"), verify, verdict("review:m", ["v1"], "not met", 1, "r1")], 1)[0]).toMatchObject({ status: "not met", verdict: "r1" });
    expect(effectiveStatuses([should("s1", 1, "one"), verify, verdict("review:m", ["s1"], "fail", 1, "r2")], 1)[0]).toMatchObject({ status: "not met", verdict: "r2" });
  });

  it("keeps a qualified pass as a qualified pass, and keeps it when factory agrees", () => {
    const rows = [should("s1", 1, "one"), verdict("verify:m", ["s1"], "qualified pass"), verdict("factory", ["s1"], "pass")];
    expect(effectiveStatuses(rows, 1)[0]).toMatchObject({ status: "qualified pass" });
  });

  it("does not let factory's fail change a verdict that was already not met", () => {
    const rows = [should("s1", 1, "one"), verdict("verify:m", ["s1"], "fail"), verdict("factory", ["s1"], "fail")];
    expect(effectiveStatuses(rows, 1)[0]).toMatchObject({ status: "fail" });
  });

  it("is not reported when verify gave no verdict", () => {
    expect(effectiveStatuses([should("s1", 1, "one"), verdict("factory", ["s1"], "pass")], 1)).toEqual([{ should: "s1", status: "not reported", verdict: undefined }]);
  });

  it("ignores another author's reply that is not a disagreement, and a verdict that replies to another should", () => {
    const rows = [should("s1", 1, "one"), should("s2", 2, "two"), verdict("verify:m", ["s1"], "pass"), verdict("verify:m", ["s2"], "fail"), verdict("factory", ["s2"], "pass")];
    expect(effectiveStatuses(rows, 1).map((e) => e.status)).toEqual(["pass", "fail"]);
  });

  it("judges each round on its own verdicts, with the shoulds of round 1", () => {
    const rows = [
      should("s1", 1, "one"),
      verdict("verify:m", ["s1"], "pass", 1),
      verdict("verify:m", ["s1"], "fail", 2),
      verdict("factory", ["s1"], "fail", 1),
    ];
    expect(effectiveStatuses(rows, 1)[0]).toMatchObject({ status: "not met" });
    expect(effectiveStatuses(rows, 2)[0]).toMatchObject({ status: "fail" });
    expect(effectiveStatuses(rows, 3)[0]).toMatchObject({ status: "not reported" });
  });
});

describe("passedItemNumbersFromStatements", () => {
  const task = { acceptanceCriteria: [{ index: 1, text: "one", checked: false }, { index: 2, text: "two", checked: false }, { index: 3, text: "three", checked: false }], definitionOfDone: [{ index: 1, text: "docs", checked: false }] };
  const dod = row({ kind: "should", author: "factory", ref: "d1", title: "docs", data: { source: "dod", number: 1 } });
  const base = [should("s1", 1, "one"), should("s2", 2, "two"), should("s3", 3, "three"), dod];

  it("ticks an item with a plain pass and its text unchanged, in either list", () => {
    const rows = [...base, verdict("verify:m", ["s1"], "pass"), verdict("verify:m", ["d1"], "pass")];
    expect(passedItemNumbersFromStatements(rows, task, 1)).toEqual({ ac: [1], dod: [1] });
  });

  it("does not tick a qualified pass, a fail, an item nobody judged, or a pass factory disagreed with", () => {
    const rows = [
      ...base,
      verdict("verify:m", ["s1"], "qualified pass"),
      verdict("verify:m", ["s2"], "pass"),
      verdict("factory", ["s2"], "fail"),
      verdict("verify:m", ["d1"], "fail"),
    ];
    expect(passedItemNumbersFromStatements(rows, task, 1)).toEqual({ ac: [], dod: [] });
  });

  it("does not tick an item whose text changed, or one the task no longer has", () => {
    const rows = [...base, verdict("verify:m", ["s1"], "pass"), verdict("verify:m", ["s2"], "pass"), verdict("verify:m", ["s3"], "pass")];
    const changed = { ...task, acceptanceCriteria: [{ index: 1, text: "one, reworded", checked: false }, { index: 2, text: "two", checked: false }] };
    expect(passedItemNumbersFromStatements(rows, changed, 1)).toEqual({ ac: [2], dod: [] });
  });

  it("reads the final round only", () => {
    const rows = [...base, verdict("verify:m", ["s1"], "pass", 1), verdict("verify:m", ["s1"], "fail", 2)];
    expect(passedItemNumbersFromStatements(rows, task, 2)).toEqual({ ac: [], dod: [] });
    expect(passedItemNumbersFromStatements(rows, task, 1)).toEqual({ ac: [1], dod: [] });
  });
});

describe("effectiveStatuses with thread verdicts", () => {
  it("is not changed by verdicts on problems, from review, factory or the operator", () => {
    const problem = row({ kind: "problem", author: "review:m", ref: "p1" });
    const rows = [should("s1", 1, "one"), verdict("verify:m", ["s1"], "pass"), problem, verdict("review:m", ["p1"], "not addressed", 2), verdict("factory", ["p1"], "confirmed", 2), verdict("operator", ["p1"], "approved while open", 2)];
    expect(effectiveStatuses(rows, 1)[0]).toMatchObject({ status: "pass" });
    expect(effectiveStatuses(rows, 2)[0]).toMatchObject({ status: "not reported" });
  });
});

describe("effectiveStatuses with replacement and withdrawal (the next-round rule)", () => {
  const old = should("s1", 1, "old");
  const next = row({ kind: "should", author: "operator", ref: "s2", title: "new", round: 2, replaces: ["s1"], data: { source: "ac", number: 1 } });

  it("in the round of the change shows the old should as replaced and the new one as not yet judged, whatever verify said", () => {
    const rows = [old, verdict("verify:m", ["s1"], "pass", 1), next, verdict("verify:m", ["s2"], "pass", 2, "v2")];
    expect(effectiveStatuses(rows, 2)).toEqual([
      { should: "s1", status: "replaced", verdict: undefined, replacedBy: ["s2"] },
      { should: "s2", status: "not yet judged", verdict: undefined },
    ]);
  });

  it("in the next round leaves the old should out and judges the new one", () => {
    const rows = [old, next, verdict("verify:m", ["s2"], "pass", 3, "v3")];
    expect(effectiveStatuses(rows, 3)).toEqual([{ should: "s2", status: "pass", verdict: "v3" }]);
  });

  it("before the change still shows the old should as judged", () => {
    const rows = [old, verdict("verify:m", ["s1"], "pass", 1, "v1"), next];
    expect(effectiveStatuses(rows, 1)).toEqual([{ should: "s1", status: "pass", verdict: "v1" }]);
  });

  it("shows a withdrawn should as withdrawn in the round of the withdrawal and leaves it out after", () => {
    const rows = [old, verdict("verify:m", ["s1"], "pass", 2), verdict("operator", ["s1"], "withdrawn", 2)];
    expect(effectiveStatuses(rows, 2)).toEqual([{ should: "s1", status: "withdrawn", verdict: undefined }]);
    expect(effectiveStatuses(rows, 3)).toEqual([]);
  });

  it("does not let Approve tick a replaced, not yet judged or withdrawn should, but ticks the new one a round later", () => {
    const task = { acceptanceCriteria: [{ index: 1, text: "new", checked: false }, { index: 3, text: "other", checked: false }], definitionOfDone: [] };
    const rows = [old, verdict("verify:m", ["s1"], "pass", 1), next, verdict("verify:m", ["s2"], "pass", 2), should("s3", 3, "other"), verdict("verify:m", ["s3"], "pass", 2), verdict("operator", ["s3"], "withdrawn", 2)];
    expect(passedItemNumbersFromStatements(rows, task, 2)).toEqual({ ac: [], dod: [] });
    expect(passedItemNumbersFromStatements([...rows, verdict("verify:m", ["s2"], "pass", 3)], task, 3)).toEqual({ ac: [1], dod: [] });
  });
});
