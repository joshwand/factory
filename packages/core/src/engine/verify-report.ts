import { z } from "zod";
import { isRelativeEvidencePath } from "./artifact-path.js";
import { RESERVED_NAMES_DESCRIPTION } from "./constants.js";

/** A cited path must be relative in form; the evidence step checks containment and reserved names against real paths. */
const relativePathSchema = z.string().refine(isRelativeEvidencePath, "must be a path relative to the evidence folder");

const resultSchema = z.enum(["pass", "fail"]);

/** The report schema, built around the schema each cited artifact path must satisfy. */
function reportSchemaFor<P extends z.ZodType<string>>(pathSchema: P) {
  const artifacts = z
    .array(pathSchema)
    .describe(`Files in the evidence folder that show the result, as paths relative to it. ${RESERVED_NAMES_DESCRIPTION}`);
  const testRun = z
    .object({
      command: z.string().min(1).describe("The test command you ran, as you ran it"),
      exitCode: z.number().int().describe("Its exit code"),
      transcript: pathSchema.describe(`The file in the evidence folder that holds the command's full output, as a path relative to it. ${RESERVED_NAMES_DESCRIPTION}`),
      failingTests: z.array(z.string()).optional().describe("When the exit code is not 0: the names of the failing tests, as the test runner prints them"),
      excerpt: z.string().optional().describe("When the exit code is not 0: the lines of the output that show the failures"),
    })
    .optional()
    .describe("The rerun of the project's configured test command. Required when the prompt names a test command");
  return z.object({
    writeUp: z.string().describe("Markdown write-up of the verification for the human reviewer"),
    criteria: z
      .array(
        z.object({
          kind: z.enum(["ac", "dod"]).describe("ac for an acceptance criterion, dod for a definition of done item"),
          number: z.number().int().min(1).describe("1-based number of the item in the task"),
          result: resultSchema,
          artifacts,
          note: z.string().describe("What was checked and what was seen"),
        }),
      )
      .describe("One entry per acceptance criterion and definition of done item"),
    checks: z
      .array(
        z.object({
          name: z.string().min(1),
          result: resultSchema,
          artifacts,
          note: z.string().describe("What was checked and what was seen"),
        }),
      )
      .describe("Regression and working-agreement checks"),
    testRun,
  });
}

/**
 * The structured report the verify session returns: a markdown write-up, a verdict per acceptance
 * criterion and definition of done item, and the regression and working-agreement checks it ran
 * besides. Every cited artifact path must be relative to the evidence folder.
 */
export const verifyReportSchema = reportSchemaFor(relativePathSchema);
export type VerifyReport = z.infer<typeof verifyReportSchema>;

/**
 * The same report as read back from the store by the evidence step. Artifact paths are plain strings
 * here, because the evidence step checks each one itself and drops the bad ones with a reason instead
 * of discarding the whole report.
 */
export const storedVerifyReportSchema = reportSchemaFor(z.string());
