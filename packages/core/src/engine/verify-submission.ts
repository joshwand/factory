import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { failuresMissingFrom } from "./base-tests.js";
import { NOT_A_TRANSCRIPT, VERIFY_BLOCK, type VERIFY_SUBMISSION_PATH, type VerifySubmissionOutcome } from "./constants.js";
import { checkArtifact } from "./evidence.js";
import { QUALIFIER_MESSAGE, STEP_MESSAGE, STEP_ONE_OF_FIELDS, verifyReportSchema, type AgentVerifyReport } from "./verify-report.js";
import { sha256, type TestRunResult } from "./test-run.js";

/** One thing wrong with a verify submission. */
export interface SubmissionError {
  /** Where in the report, such as `walkthrough[2].steps[1]`, or `testRun.failures[0]`. */
  path: string;
  reason: string;
  /** What the agent can change in its own report to fix it. Never a different verdict. */
  guidance: string;
  /** False when the cause is a factory-owned input (the test log) that no resubmission can change. */
  correctable: boolean;
}

export type SubmissionCheck =
  | { ok: true; report: AgentVerifyReport }
  | {
      ok: false;
      errors: SubmissionError[];
      /** The block messages for the same problems when the run stops on them, in the wording of VERIFY_BLOCK. */
      blocks: string[];
    };

/** The payload of a `run.verifySubmission` event: the outcome of one submit_report call, never the report itself. */
export interface VerifySubmissionPayload {
  runId: number;
  round: number;
  stepId: number;
  /** Submissions used when the call ended, this one included when it counted. */
  attempt: number;
  outcome: VerifySubmissionOutcome;
  /** On an acceptance: whether it came first try or after a rejection. */
  path?: (typeof VERIFY_SUBMISSION_PATH)[keyof typeof VERIFY_SUBMISSION_PATH];
  /** On a rejection: false when no resubmission can fix it. */
  correctable?: boolean;
  /** At most MAX_LOGGED_SUBMISSION_REASONS short `path: reason` strings. */
  reasons: string[];
  /** The distinct guidance lines of a rejection. */
  guidance?: string[];
}

export interface SubmissionContext {
  /** Factory's own run of the project's test command; with `command`, it turns on the test log rules. */
  factoryRun?: TestRunResult;
  /** The configured verify.tests command. */
  command?: string;
  /** The round's trusted evidence folder, where the test log lives. */
  evidenceRoot: string;
}

const GUIDANCE = {
  schemaDefault: "correct the value so it matches the tool's input schema for this field",
  missingField: (field: string): string => `add the required field \`${field}\``,
  qualifier: "set `qualifier` to a non-blank sentence saying what limits the pass, such as what you could not observe in the real app",
  stepRule:
    "give `frame` with the path of the captured file in the evidence folder, or `notObserved` saying what the frame needed to show; do not give both and do not leave both out",
  notListed:
    "list in `testRun.failures` every failing test, each named exactly as it appears in the saved test log; factory's exit code and command are fixed and cannot be changed",
  notInLog: (log: string): string => `copy the test name exactly as it appears in \`${log}\`, or remove the entry if that test did not fail in the log`,
  logOwned: "this is a factory-owned input that a resubmission cannot change; do not edit the test log",
} as const;

/** `walkthrough[2].steps[1].caption` from a Zod issue path. */
export function formatIssuePath(segments: readonly PropertyKey[]): string {
  let out = "";
  for (const segment of segments) {
    if (typeof segment === "number") out += `[${segment}]`;
    else out += out === "" ? String(segment) : `.${String(segment)}`;
  }
  return out === "" ? "(report)" : out;
}

type Issue = z.core.$ZodIssue;

const issueKey = (i: Issue): string => `${i.code}|${formatIssuePath(i.path)}|${i.message}`;

/** Zod's text for a missing required value. */
const isMissing = (i: Issue): boolean => i.code === "invalid_type" && /received undefined/.test(i.message);

function guidanceFor(i: Issue, fieldPath: string): string {
  if (i.message === QUALIFIER_MESSAGE || fieldPath.endsWith("qualifier")) return GUIDANCE.qualifier;
  if (isMissing(i)) return GUIDANCE.missingField(String(i.path.at(-1) ?? "field"));
  if (i.code === "unrecognized_keys") return "remove the fields the schema does not have";
  return GUIDANCE.schemaDefault;
}

/**
 * Turns Zod issues into submission errors, one per problem. A union that failed (the walkthrough step and
 * a pass's qualifier) reports the problems all its branches share, and the step rule when every branch
 * failed only on `frame` and `notObserved`.
 */
function flatten(issues: readonly Issue[], prefix: readonly PropertyKey[] = []): SubmissionError[] {
  const out: SubmissionError[] = [];
  for (const issue of issues) {
    const full = [...prefix, ...issue.path];
    if (issue.code === "invalid_union" && issue.errors.length > 0) {
      const branches = issue.errors as Issue[][];
      const shared = branches[0]!.filter((i) => branches.every((b) => b.some((j) => issueKey(j) === issueKey(i))));
      const sharedKeys = new Set(shared.map(issueKey));
      out.push(...flatten(shared, full));
      const rest = branches.map((b) => b.filter((i) => !sharedKeys.has(issueKey(i))));
      if (rest.every((r) => r.length > 0)) {
        const onlyStepFields = rest.every((r) => r.every((i) => i.path[0] !== undefined && STEP_ONE_OF_FIELDS.has(i.path[0])));
        if (onlyStepFields) {
          out.push({ path: formatIssuePath(full), reason: STEP_MESSAGE, guidance: GUIDANCE.stepRule, correctable: true });
        } else {
          out.push(...flatten(rest[0]!, full));
        }
      }
      continue;
    }
    const fieldPath = formatIssuePath(full);
    out.push({ path: fieldPath, reason: issue.message, guidance: guidanceFor(issue, fieldPath), correctable: true });
  }
  return out;
}

/** The failing test names the candidate lists, even when the rest of the report is invalid. */
function listedFailures(candidate: unknown): string[] {
  const failures = (candidate as { testRun?: { failures?: unknown } } | null | undefined)?.testRun?.failures;
  if (!Array.isArray(failures)) return [];
  return [...new Set(failures.filter((f): f is string => typeof f === "string").map((f) => f.trim()).filter((f) => f !== ""))];
}

/**
 * Checks a verify report against factory's rules and changes nothing: the report schema (the same one the
 * session's tool advertises), then, when the project has a test command, the rules about factory's saved
 * test log (the exit code and the failing tests the agent lists). Findings that downgrade an entry
 * instead of rejecting it, such as a missing observation or a frame that does not resolve, belong to the
 * evidence step and are not checked here. Reads the test log; writes nothing.
 */
export async function validateVerifySubmission(candidate: unknown, context: SubmissionContext): Promise<SubmissionCheck> {
  const errors: SubmissionError[] = [];
  const blocks: string[] = [];
  const parsed = verifyReportSchema.safeParse(candidate);
  if (!parsed.success) {
    const schemaErrors = flatten(parsed.error.issues);
    errors.push(...schemaErrors);
    blocks.push(VERIFY_BLOCK.noReport(schemaErrors.map((e) => `${e.path}: ${e.reason}`).join("; ")));
  }
  const { factoryRun, command, evidenceRoot } = context;
  if (command !== undefined && factoryRun !== undefined) {
    const log = factoryRun.log;
    let logText: string | undefined;
    const logProblem = (block: string): void => {
      errors.push({ path: "testRun.transcript", reason: block, guidance: GUIDANCE.logOwned, correctable: false });
      blocks.push(block);
    };
    const checked = await checkArtifact(evidenceRoot, log);
    if (!checked.ok) logProblem(VERIFY_BLOCK.testTranscript(log, checked.reason));
    else if (NOT_A_TRANSCRIPT.includes(checked.path)) logProblem(VERIFY_BLOCK.testTranscriptNotAllowed(log));
    else {
      const content = await readFile(path.join(evidenceRoot, checked.path));
      if (sha256(content) !== factoryRun.logSha256) logProblem(VERIFY_BLOCK.testRunLogChanged(log));
      else if (content.length === 0) logProblem(VERIFY_BLOCK.testTranscriptEmpty(log));
      else logText = content.toString("utf8");
    }
    if (factoryRun.exitCode !== 0) {
      const failures = parsed.success ? [...new Set((parsed.data.testRun?.failures ?? []).map((f) => f.trim()).filter((f) => f !== ""))] : listedFailures(candidate);
      const testRunIssue = !parsed.success && errors.some((e) => e.path.startsWith("testRun"));
      if (failures.length === 0) {
        if (!testRunIssue) {
          errors.push({
            path: "testRun.failures",
            reason: `factory's test run exited with code ${factoryRun.exitCode} and the report lists no failing tests`,
            guidance: GUIDANCE.notListed,
            correctable: true,
          });
        }
        blocks.push(VERIFY_BLOCK.testFailuresNotListed(factoryRun.command, factoryRun.exitCode));
      } else if (logText !== undefined) {
        const missing = failuresMissingFrom(failures, logText);
        for (const name of missing) {
          errors.push({
            path: `testRun.failures[${failures.indexOf(name)}]`,
            reason: `"${name}" does not appear in the saved test log ${log}`,
            guidance: GUIDANCE.notInLog(log),
            correctable: true,
          });
        }
        if (missing.length > 0) blocks.push(VERIFY_BLOCK.testFailureNotInTranscript(missing));
      } else {
        blocks.push(VERIFY_BLOCK.testRunFailed(factoryRun.command, factoryRun.exitCode));
      }
    }
  }
  if (errors.length === 0 && parsed.success) return { ok: true, report: parsed.data };
  return { ok: false, errors, blocks: [...new Set(blocks)] };
}

/** The error list as `path: reason` strings, at most `limit` of them. */
export function shortReasons(errors: readonly SubmissionError[], limit: number): string[] {
  const shown = errors.slice(0, limit).map((e) => `${e.path}: ${e.reason}`);
  return errors.length > limit ? [...shown, `and ${errors.length - limit} more`] : shown;
}

/** What the `submit_report` tool answers. */
export interface SubmissionAnswer {
  accepted: boolean;
  /** Submissions used so far, this one included when it counted. */
  attempt: number;
  max: number;
  /** Set on a rejection that can be corrected. */
  errors?: readonly { path: string; reason: string; guidance: string }[];
  message: string;
}

/** The tool's answer text: JSON, so the agent reads the same fields every time. */
export function formatSubmissionAnswer(answer: SubmissionAnswer): string {
  const { accepted, attempt, max, errors, message } = answer;
  return JSON.stringify(
    {
      accepted,
      attempt: `${attempt} of ${max}`,
      remaining: Math.max(0, max - attempt),
      message,
      ...(errors ? { errors: errors.map(({ path: errorPath, reason, guidance }) => ({ path: errorPath, reason, guidance })) } : {}),
    },
    null,
    2,
  );
}
