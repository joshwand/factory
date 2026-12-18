import { z } from "zod";
import { isRelativeEvidencePath } from "./artifact-path.js";
import { CLAIMS_MET, DECISION_SEVERITIES, PROOF_METHODS, REQUIREMENT_STATUSES, RESERVED_NAMES_DESCRIPTION } from "./constants.js";

/** A cited path must be relative in form; the evidence step checks containment and reserved names against real paths. */
const relativePathSchema = z.string().refine(isRelativeEvidencePath, "must be a path relative to the evidence folder");

const statusSchema = z
  .enum(REQUIREMENT_STATUSES)
  .describe(
    "pass; fail; not met (the work does not do what the requirement says); not reported (you could not check it); not applicable; flaky (failed, then passed on rerun); reason wrong (a recorded reason that the evidence contradicts); qualified pass (met, with a stated limit such as not observed in the real app, given in `qualifier`)",
  );
const methodSchema = z
  .enum(PROOF_METHODS)
  .describe("observed (watched in the real app), test (a test assertion cited), read (code or diff read), none");
const proofSchema = z.string().describe("The proof quoted, not only linked: the test name and assertion, the diff lines, the log lines or the frame caption. Empty when there is none");
const noteSchema = z.string().describe("What was checked and what was seen");
const checkAfterMergeSchema = z
  .string()
  .optional()
  .describe("Only when this can be checked only after the change is merged: what to check, and when or where it becomes checkable. Leave out otherwise");

/** A cited stretch of the run's diff. */
const diffHunkSchema = z.object({
  path: z.string().min(1).describe("File path relative to the repo root"),
  startLine: z.number().int().min(1).describe("First line of the hunk in the file as it is at the run's commit"),
  endLine: z.number().int().min(1).describe("Last line of the hunk, inclusive"),
});

const QUALIFIED_PASS = "qualified pass" satisfies (typeof REQUIREMENT_STATUSES)[number];
const QUALIFIER_MESSAGE = "a qualified pass must say what limits it in `qualifier`";
/** At least one non-whitespace character. */
const NOT_BLANK = /\S/;

/**
 * A criteria or checks entry: `fields` plus a status, where a qualified pass must say what limits it. The rule is
 * a union on `status` so that it appears in the JSON Schema the SDK enforces during the session; a Zod
 * refinement would not.
 */
function withStatus<F extends z.ZodRawShape>(fields: F) {
  return z.discriminatedUnion("status", [
    z.object({
      ...fields,
      status: statusSchema.exclude([QUALIFIED_PASS]).describe(statusSchema.description ?? ""),
      qualifier: z.string().optional().describe("For a qualified pass: what limits it. Leave out otherwise"),
    }),
    z.object({
      ...fields,
      status: z.literal(QUALIFIED_PASS).describe("qualified pass: met, with a stated limit given in `qualifier`"),
      qualifier: z.string({ error: QUALIFIER_MESSAGE }).regex(NOT_BLANK, QUALIFIER_MESSAGE).describe("What limits the pass, such as not observed in the real app"),
    }),
  ]);
}
const STEP_MESSAGE = "a walkthrough step needs exactly one of `frame` and `notObserved`";
/** The two step fields of which a walkthrough step needs exactly one. */
const STEP_ONE_OF_FIELDS: ReadonlySet<PropertyKey> = new Set(["frame", "notObserved"]);
/**
 * Whether every branch of a failed step union failed only on `frame` or `notObserved`, so the step rule is
 * the cause. Any other failure, such as a missing `caption`, keeps Zod's own message and nested errors.
 */
const onlyStepFieldsFailed = (branches: readonly (readonly { path: readonly PropertyKey[] }[])[]): boolean =>
  branches.every((issues) => issues.every((i) => i.path[0] !== undefined && STEP_ONE_OF_FIELDS.has(i.path[0])));

/** The report schema, built around the schema each cited artifact path must satisfy. */
function reportSchemaFor<P extends z.ZodType<string>>(pathSchema: P) {
  const artifacts = z
    .array(pathSchema)
    .describe(`Files in the evidence folder that show the result, as paths relative to it. ${RESERVED_NAMES_DESCRIPTION}`);
  const diffHunks = z
    .array(diffHunkSchema)
    .describe(
      `Diff hunks that show the result. A hunk (file and line range at the run's commit) is valid proof for a requirement about docs, config or code structure; factory checks that the lines changed since the base commit. A pass that cites no valid artifact or hunk counts as fail. Statuses that claim a pass: ${CLAIMS_MET.join(", ")}`,
    );
  const testRun = z
    .object({
      command: z.string().min(1).describe("The test command you ran, as you ran it"),
      exitCode: z.number().int().describe("Its exit code"),
      transcript: pathSchema.describe(`The file in the evidence folder that holds the command's full output, as a path relative to it. ${RESERVED_NAMES_DESCRIPTION}`),
      failures: z
        .array(z.string().min(1))
        .optional()
        .describe("When the exit code is not 0: every failing test, each named as it appears in the transcript (file and test name). Factory reruns these on the base commit"),
      excerpt: z.string().optional().describe("When the exit code is not 0: the lines of the output that show the failures"),
    })
    .optional()
    .describe("The rerun of the project's configured test command. Required when the prompt names a test command");
  /*
   * A step has exactly one of `frame` and `notObserved`. The rule is a union of two closed objects so that
   * it appears in the JSON Schema the SDK enforces during the session; a Zod refinement would not.
   */
  const stepFields = {
    step: z.string().min(1).describe("What the user does or sees at this step"),
    caption: z.string().describe("What the frame shows"),
  };
  const observedStep = z.strictObject({
    ...stepFields,
    frame: pathSchema.describe(
      `The screenshot, recording, terminal session or log excerpt captured for this step, in the evidence folder, as a path relative to it. ${RESERVED_NAMES_DESCRIPTION}`,
    ),
    notObserved: z.never().optional().describe("Leave out when `frame` is set"),
  });
  const unobservedStep = z.strictObject({
    ...stepFields,
    notObserved: z
      .string()
      .min(1)
      .describe("When you did not capture this step, including a step you checked only by reading code or docs: what the frame needed to show"),
    frame: z.never().optional().describe("Leave out when `notObserved` is set"),
  });
  const step = z.union([observedStep, unobservedStep], {
    error: (issue) => (issue.code === "invalid_union" && onlyStepFieldsFailed(issue.errors) ? STEP_MESSAGE : undefined),
  });
  return z.object({
    writeUp: z.string().describe("Markdown write-up of the verification for the human reviewer"),
    driveGuidance: z
      .object({
        found: z.boolean().describe("True when the repo documents how to drive the real app: a verification skill, or instructions in CLAUDE.md or AGENTS.md"),
        source: z.string().describe("Where you found it, or what is missing when found is false"),
      })
      .describe("Whether the repo gave you a documented way to drive the real app. When it did not, factory blocks the run and says what is missing"),
    criteria: z
      .array(
        withStatus({
          kind: z.enum(["ac", "dod"]).describe("ac for an acceptance criterion, dod for a definition of done item"),
          number: z.number().int().min(1).describe("1-based number of the item in the task"),
          method: methodSchema,
          proof: proofSchema,
          artifacts,
          diffHunks: diffHunks.optional(),
          note: noteSchema,
          checkAfterMerge: checkAfterMergeSchema,
        }),
      )
      .describe("One entry per acceptance criterion and definition of done item"),
    checks: z
      .array(
        withStatus({
          name: z.string().min(1),
          method: methodSchema,
          proof: proofSchema,
          artifacts,
          diffHunks: diffHunks.optional(),
          note: noteSchema,
          checkAfterMerge: checkAfterMergeSchema,
        }),
      )
      .describe("Regression and working-agreement checks"),
    walkthrough: z
      .array(
        z.object({
          scenario: z.string().min(1).describe("Name of a scenario in the approved verification plan"),
          spec: z.string().describe("One line saying what the scenario is"),
          steps: z.array(step).describe("One entry per step of the scenario"),
        }),
      )
      .describe("One section per scenario of the approved verification plan, with a frame for each step or Not observed"),
    decisions: z
      .array(
        z.object({
          severity: z.enum(DECISION_SEVERITIES).describe("red: changes what was built; yellow: should be settled; green: minor"),
          text: z.string().min(1).describe("The decision, as a sentence"),
          requirement: z.string().optional().describe("The requirement it belongs to, as an id and short name; leave out when none"),
        }),
      )
      .describe("Choices visible in the diff that the reviewer may overrule: readings of an ambiguous requirement, scope calls, user-visible formats, changes the task did not ask for. Not plain bugs, and not keeping existing behavior"),
    testRun,
  });
}

/**
 * The structured report the verify session returns: a markdown write-up, whether the repo documents how
 * to drive the app, a status, method, proof excerpt and note per acceptance criterion and definition of
 * done item, the regression and working-agreement checks, a walkthrough of frames per scenario step and
 * the decisions the agent can see in the diff. Every cited artifact path must be relative to the evidence folder.
 */
export const verifyReportSchema = reportSchemaFor(relativePathSchema);
export type VerifyReport = z.infer<typeof verifyReportSchema>;
export type ReportedEntry = VerifyReport["criteria"][number];
export type DiffHunkCitation = z.infer<typeof diffHunkSchema>;

/**
 * The same report as read back from the store by the evidence step. Artifact paths are plain strings
 * here, because the evidence step checks each one itself and drops the bad ones with a reason instead
 * of discarding the whole report.
 */
export const storedVerifyReportSchema = reportSchemaFor(z.string());
