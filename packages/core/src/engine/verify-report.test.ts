import { describe, expect, it } from "vitest";
import { verifyReportSchema } from "./verify-report.js";

const valid = {
  writeUp: "# Verified",
  criteria: [{ kind: "ac", number: 1, result: "pass", artifacts: ["tests/out.log"], note: "ran" }],
  checks: [{ name: "regression", result: "fail", artifacts: [], note: "broke" }],
};

describe("verifyReportSchema", () => {
  it("parses a valid report", () => {
    expect(verifyReportSchema.parse(valid)).toEqual(valid);
  });

  it.each([
    ["kind", { criteria: [{ ...valid.criteria[0], kind: "other" }] }],
    ["result", { criteria: [{ ...valid.criteria[0], result: "maybe" }] }],
    ["number zero", { criteria: [{ ...valid.criteria[0], number: 0 }] }],
    ["fractional number", { criteria: [{ ...valid.criteria[0], number: 1.5 }] }],
    ["absolute artifact", { criteria: [{ ...valid.criteria[0], artifacts: ["/etc/passwd"] }] }],
    ["home artifact", { criteria: [{ ...valid.criteria[0], artifacts: ["~/x"] }] }],
    ["empty artifact", { criteria: [{ ...valid.criteria[0], artifacts: [""] }] }],
    ["check result", { checks: [{ ...valid.checks[0], result: "skip" }] }],
    ["missing write-up", { writeUp: undefined }],
  ])("rejects a bad %s", (_label, patch) => {
    expect(verifyReportSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});
