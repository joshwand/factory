import { describe, expect, it } from "vitest";
import { STATUS_PRESENTATION, STATUS_SEPARATOR, queuePositionText, statusDetail, statusText } from "./status.js";
import { RUN_STATUS_KINDS, type RunStatus } from "./types.js";

const NOW = 1_000_000_000;
const AGO = (ms: number): number => NOW - ms;

const SAMPLES: RunStatus[] = [
  { kind: "queued" },
  { kind: "working", role: "implement", step: 3, startedAt: AGO(134_000) },
  { kind: "awaiting-plan", since: AGO(65_000) },
  { kind: "question", role: "verify", askedAt: AGO(5_000) },
  { kind: "merge-refused", reason: "tests-failed", since: AGO(61_000) },
  { kind: "review-blocks", since: AGO(3_000) },
  { kind: "ready", since: AGO(120_000) },
  { kind: "blocked", step: "implement", at: AGO(1_000) },
  { kind: "aborted", actor: "josh", fromState: "implement" },
  { kind: "merged", mergedAt: AGO(1_000) },
];

describe("run status table", () => {
  it("has a label and tone for every status kind, and a sample for each", () => {
    for (const kind of RUN_STATUS_KINDS) expect(STATUS_PRESENTATION[kind], kind).toBeDefined();
    expect(SAMPLES.map((s) => s.kind).sort()).toEqual([...RUN_STATUS_KINDS].sort());
    expect(Object.keys(STATUS_PRESENTATION).sort()).toEqual([...RUN_STATUS_KINDS].sort());
  });

  it("uses the agreed labels and tones", () => {
    expect(STATUS_PRESENTATION).toEqual({
      queued: { label: "Queued", tone: "grey" },
      working: { label: "Working", tone: "teal" },
      "awaiting-plan": { label: "Plan ready for you", tone: "orange" },
      question: { label: "Question for you", tone: "orange" },
      "merge-refused": { label: "Merge refused", tone: "orange" },
      "review-blocks": { label: "Review blocks, your call", tone: "orange" },
      ready: { label: "Ready for your review", tone: "orange" },
      blocked: { label: "Blocked", tone: "red" },
      aborted: { label: "Aborted", tone: "grey" },
      merged: { label: "Merged", tone: "green" },
    });
  });

  it("renders each kind's detail", () => {
    const sep = STATUS_SEPARATOR;
    expect(statusDetail(SAMPLES[0]!, NOW)).toBe("");
    expect(statusDetail(SAMPLES[1]!, NOW)).toBe(`implement #3${sep}2m 14s`);
    expect(statusDetail(SAMPLES[2]!, NOW)).toBe("waiting 1m 05s");
    expect(statusDetail(SAMPLES[3]!, NOW)).toBe(`verify${sep}waiting 5s`);
    expect(statusDetail(SAMPLES[4]!, NOW)).toBe(`tests-failed${sep}waiting 1m 01s`);
    expect(statusDetail(SAMPLES[5]!, NOW)).toBe("waiting 3s");
    expect(statusDetail(SAMPLES[6]!, NOW)).toBe("waiting 2m 00s");
    expect(statusDetail(SAMPLES[7]!, NOW)).toBe("implement");
    expect(statusDetail(SAMPLES[8]!, NOW)).toBe(`josh${sep}from implement`);
    expect(statusDetail(SAMPLES[9]!, NOW)).toContain(String(new Date(AGO(1_000)).getFullYear()));
  });

  it("copes with missing fields", () => {
    expect(statusDetail({ kind: "working", role: null, step: null, startedAt: null }, NOW)).toBe("");
    expect(statusDetail({ kind: "blocked", step: null, at: 1 }, NOW)).toBe("");
    expect(statusDetail({ kind: "aborted", actor: null, fromState: null }, NOW)).toBe("");
  });

  it("joins label and detail for the accessible name", () => {
    expect(statusText({ kind: "queued" }, NOW)).toBe("Queued");
    expect(statusText(SAMPLES[1]!, NOW)).toBe(`Working${STATUS_SEPARATOR}implement #3${STATUS_SEPARATOR}2m 14s`);
  });

  it("words the queue position", () => {
    expect(queuePositionText(2)).toBe("#2 in queue");
    expect(queuePositionText(null)).toBe("");
    expect(queuePositionText(undefined)).toBe("");
  });
});
