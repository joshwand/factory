import { Ajv } from "ajv";
import { z } from "zod";
import { describe, expect, it } from "vitest";
import { PROOF_METHODS, REQUIREMENT_STATUSES } from "./constants.js";
import { outputJsonSchema } from "../runner/structured-output.js";
import { storedVerifyReportSchema, verifyReportSchema } from "./verify-report.js";

const entry = { status: "pass", method: "test", proof: "it('works') expect(x).toBe(1)", artifacts: ["tests/out.log"], note: "ran" };
const valid = {
  stepVerdicts: [],
  writeUp: "# Verified",
  driveGuidance: { found: true, source: "CLAUDE.md" },
  criteria: [{ kind: "ac", number: 1, ...entry }],
  checks: [{ name: "regression", status: "fail", method: "observed", proof: "", artifacts: [], note: "broke" }],
  walkthrough: [{ scenario: "Open the page", spec: "The page loads", steps: [{ step: "Open it", frame: "shots/open.png", caption: "the page" }] }],
  decisions: [{ severity: "yellow", text: "Kept the old format", requirement: "AC 1: schema" }],
};

const withCriterion = (patch: Record<string, unknown>) => ({ ...valid, criteria: [{ ...valid.criteria[0], ...patch }] });
const withStep = (step: Record<string, unknown>) => ({ ...valid, walkthrough: [{ ...valid.walkthrough[0], steps: [step] }] });

describe("verifyReportSchema", () => {
  it("parses a valid report", () => {
    expect(verifyReportSchema.parse(valid)).toEqual(valid);
    const { stepVerdicts, ...legacy } = valid;
    expect(storedVerifyReportSchema.parse(legacy).stepVerdicts).toEqual(stepVerdicts);
  });

  it.each(REQUIREMENT_STATUSES)("accepts status %s", (status) => {
    const patch = status === "qualified pass" ? { status, qualifier: "not observed in the real app" } : { status };
    expect(verifyReportSchema.safeParse(withCriterion(patch)).success).toBe(true);
  });

  it.each(PROOF_METHODS)("accepts method %s", (method) => {
    expect(verifyReportSchema.safeParse(withCriterion({ method })).success).toBe(true);
  });

  it("accepts diff hunks as proof", () => {
    const report = withCriterion({ artifacts: [], diffHunks: [{ path: "docs/a.md", startLine: 3, endLine: 9 }] });
    expect(verifyReportSchema.parse(report).criteria[0]!.diffHunks).toEqual([{ path: "docs/a.md", startLine: 3, endLine: 9 }]);
  });

  it("accepts empty walkthrough and decisions", () => {
    expect(verifyReportSchema.safeParse({ ...valid, walkthrough: [], decisions: [] }).success).toBe(true);
  });

  it("accepts a relative file whose name merely starts with a tilde", () => {
    expect(verifyReportSchema.safeParse(withCriterion({ artifacts: ["~notes.txt"] })).success).toBe(true);
  });

  it("tells the agent which names factory reserves", () => {
    const shape = JSON.stringify(z.toJSONSchema(verifyReportSchema));
    expect(shape).toContain("evidence.md");
    expect(shape).toContain("factory/");
  });

  describe("walkthrough steps", () => {
    it("accepts a step with a frame", () => {
      expect(verifyReportSchema.safeParse(withStep({ step: "s", frame: "a.png", caption: "c" })).success).toBe(true);
    });
    it("accepts a step that was not observed and says what the frame needed", () => {
      expect(verifyReportSchema.safeParse(withStep({ step: "s", caption: "", notObserved: "the error banner" })).success).toBe(true);
    });
    it("rejects a step with neither a frame nor not-observed text", () => {
      expect(verifyReportSchema.safeParse(withStep({ step: "s", caption: "c" })).success).toBe(false);
    });
    it("rejects a step with both", () => {
      expect(verifyReportSchema.safeParse(withStep({ step: "s", frame: "a.png", caption: "c", notObserved: "x" })).success).toBe(false);
    });
    it("rejects an absolute frame path", () => {
      expect(verifyReportSchema.safeParse(withStep({ step: "s", frame: "/etc/passwd", caption: "c" })).success).toBe(false);
    });
    it("names the step rule when a step has neither or both", () => {
      for (const s of [{ step: "s", caption: "c" }, { step: "s", frame: "a.png", caption: "c", notObserved: "x" }]) {
        const issues = verifyReportSchema.safeParse(withStep(s)).error?.issues ?? [];
        expect(issues.map((i) => i.message)).toEqual(["a walkthrough step needs exactly one of `frame` and `notObserved`"]);
      }
    });

    it("names the real field, not the step rule, when a step is missing its caption", () => {
      const issues = verifyReportSchema.safeParse(withStep({ step: "s", frame: "a.png" })).error?.issues ?? [];
      expect(issues.map((i) => i.message)).not.toContain("a walkthrough step needs exactly one of `frame` and `notObserved`");
      expect(JSON.stringify(issues)).toContain('"caption"');
    });

    describe("in the JSON Schema the SDK enforces during the session", () => {
      const validate = new Ajv({ strict: false }).compile(outputJsonSchema(verifyReportSchema));
      it.each([
        ["a frame", { step: "s", frame: "a.png", caption: "c" }, true],
        ["notObserved", { step: "s", caption: "", notObserved: "the error banner" }, true],
        ["neither", { step: "s", caption: "c" }, false],
        ["both", { step: "s", frame: "a.png", caption: "c", notObserved: "x" }, false],
        ["an empty notObserved", { step: "s", caption: "c", notObserved: "" }, false],
      ])("a step with %s is valid: %s", (_name, s, ok) => {
        expect(validate(withStep(s))).toBe(ok);
      });
    });
  });

  describe("the qualifier rule in the JSON Schema the SDK enforces during the session", () => {
    const validate = new Ajv({ strict: false }).compile(outputJsonSchema(verifyReportSchema));
    const withCheck = (patch: Record<string, unknown>) => ({ ...valid, checks: [{ ...valid.checks[0], ...patch }] });
    it.each([
      ["a qualified pass with a qualifier", { status: "qualified pass", qualifier: "not observed in the real app" }, true],
      ["a qualified pass with no qualifier", { status: "qualified pass" }, false],
      ["a qualified pass with a blank qualifier", { status: "qualified pass", qualifier: "  " }, false],
      ["a pass with no qualifier", { status: "pass" }, true],
    ])("%s is valid: %s", (_name, patch, ok) => {
      expect(validate(withCriterion(patch))).toBe(ok);
      expect(validate(withCheck(patch))).toBe(ok);
    });
  });

  it("names the qualifier rule when a qualified pass has no qualifier", () => {
    const issues = verifyReportSchema.safeParse(withCriterion({ status: "qualified pass" })).error?.issues ?? [];
    expect(issues.map((i) => i.message)).toEqual(["a qualified pass must say what limits it in `qualifier`"]);
  });

  it("rejects a qualified pass without a qualifier", () => {
    expect(verifyReportSchema.safeParse(withCriterion({ status: "qualified pass" })).success).toBe(false);
    expect(verifyReportSchema.safeParse(withCriterion({ status: "qualified pass", qualifier: "  " })).success).toBe(false);
  });

  it("rejects the older shape with a result and no method, proof, walkthrough or decisions", () => {
    const older = { writeUp: "w", criteria: [{ kind: "ac", number: 1, result: "pass", artifacts: ["a.log"], note: "n" }], checks: [] };
    expect(verifyReportSchema.safeParse(older).success).toBe(false);
    expect(storedVerifyReportSchema.safeParse(older).success).toBe(false);
  });

  it("stored schema keeps a bad artifact path for the evidence step to drop", () => {
    expect(storedVerifyReportSchema.safeParse(withCriterion({ artifacts: ["/etc/passwd"] })).success).toBe(true);
  });

  it.each([
    ["kind", { kind: "other" }],
    ["status", { status: "maybe" }],
    ["method", { method: "guessed" }],
    ["missing proof", { proof: undefined }],
    ["number zero", { number: 0 }],
    ["fractional number", { number: 1.5 }],
    ["hunk start zero", { diffHunks: [{ path: "a", startLine: 0, endLine: 1 }] }],
    ["hunk with empty path", { diffHunks: [{ path: "", startLine: 1, endLine: 1 }] }],
    ["absolute artifact", { artifacts: ["/etc/passwd"] }],
    ["home artifact", { artifacts: ["~/x"] }],
    ["bare tilde artifact", { artifacts: ["~"] }],
    ["backslash artifact", { artifacts: ["a\\b.log"] }],
    ["drive-letter artifact", { artifacts: ["C:/x.log"] }],
    ["empty artifact", { artifacts: [""] }],
  ])("rejects a bad %s", (_label, patch) => {
    expect(verifyReportSchema.safeParse(withCriterion(patch)).success).toBe(false);
  });

  it.each([
    ["check status", { checks: [{ ...valid.checks[0], status: "skip" }] }],
    ["decision severity", { decisions: [{ severity: "orange", text: "t" }] }],
    ["empty decision text", { decisions: [{ severity: "red", text: "" }] }],
    ["missing guidance", { driveGuidance: undefined }],
    ["missing write-up", { writeUp: undefined }],
  ])("rejects a bad %s", (_label, patch) => {
    expect(verifyReportSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});
