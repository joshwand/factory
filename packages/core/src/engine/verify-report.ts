import { z } from "zod";

/** A path is relative when it is non-empty and neither absolute nor home-relative (containment in the evidence folder is checked separately). */
const relativePathSchema = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith("/") && !p.startsWith("~") && !/^[A-Za-z]:[\\/]/.test(p), "must be a path relative to the evidence folder");

const resultSchema = z.enum(["pass", "fail"]);

const artifactsSchema = z.array(relativePathSchema).describe("Files in the evidence folder that show the result, as paths relative to it");

/** The verdict on one acceptance criterion or definition of done item. */
export const criterionReportSchema = z.object({
  kind: z.enum(["ac", "dod"]).describe("ac for an acceptance criterion, dod for a definition of done item"),
  number: z.number().int().min(1).describe("1-based number of the item in the task"),
  result: resultSchema,
  artifacts: artifactsSchema,
  note: z.string().describe("What was checked and what was seen"),
});

/** The verdict on a regression or working-agreement check. */
export const checkReportSchema = z.object({
  name: z.string().min(1),
  result: resultSchema,
  artifacts: artifactsSchema,
  note: z.string().describe("What was checked and what was seen"),
});

/**
 * The structured report the verify session returns and the evidence step reads: a markdown write-up,
 * a verdict per acceptance criterion and definition of done item, and the checks it ran besides.
 */
export const verifyReportSchema = z.object({
  writeUp: z.string().describe("Markdown write-up of the verification for the human reviewer"),
  criteria: z.array(criterionReportSchema).describe("One entry per acceptance criterion and definition of done item"),
  checks: z.array(checkReportSchema).describe("Regression and working-agreement checks"),
});
export type VerifyReport = z.infer<typeof verifyReportSchema>;
export type CriterionReport = z.infer<typeof criterionReportSchema>;
export type CheckReport = z.infer<typeof checkReportSchema>;
