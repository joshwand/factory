import { stripVTControlCharacters } from "node:util";
import { z } from "zod";
import { BASE_LOG_PREFIX, BASE_TESTS_NO_REPORT_NOTE, FAILURE_STATUS, RESERVED_NAMES_DESCRIPTION, SAVE_CHECK_TOOL, type FailureStatus } from "./constants.js";

/** What the base-tests agent reports for each test it was asked about. */
export const baseTestsReportSchema = z.object({
  results: z
    .array(
      z.object({
        test: z.string().min(1).describe("The test exactly as it was given to you"),
        failsOnBase: z.boolean().describe("True when the test fails on the base commit, false when it passes there"),
        log: z.string().optional().describe("The log you saved for this test, relative to the evidence folder"),
        note: z.string().describe("What you ran and what you saw"),
      }),
    )
    .describe("One entry per test you were given"),
  summary: z.string().describe("How you ran the tests and anything that limited the check"),
});
export type BaseTestsReport = z.infer<typeof baseTestsReportSchema>;

/** One failing test of the verify rerun and how it compares with the base commit. */
export interface BaseComparisonEntry {
  test: string;
  status: FailureStatus;
  note: string;
  log?: string;
}

/** The comparison factory saves on the base-tests step. */
export interface BaseComparison {
  command: string;
  exitCode: number;
  baseSha: string;
  entries: BaseComparisonEntry[];
  summary: string;
}

/**
 * Compares each failing test with what the base-tests agent found. A test the agent did not report on is
 * "not checked on base", never assumed to be already failing.
 */
export function classifyFailures(failures: readonly string[], report: BaseTestsReport | undefined): BaseComparisonEntry[] {
  const unique = [...new Set(failures.map((f) => f.trim()).filter((f) => f !== ""))];
  return unique.map((test) => {
    const found = report?.results.find((r) => r.test.trim() === test);
    if (!found) return { test, status: FAILURE_STATUS.notChecked, note: BASE_TESTS_NO_REPORT_NOTE };
    return {
      test,
      status: found.failsOnBase ? FAILURE_STATUS.alreadyFailing : FAILURE_STATUS.new,
      note: found.note,
      ...(found.log ? { log: found.log } : {}),
    };
  });
}

/** The tests that are not shown to fail on base: the ones that make a verify rerun failure the run's own. */
export const newFailures = (entries: readonly BaseComparisonEntry[]): string[] =>
  entries.filter((e) => e.status !== FAILURE_STATUS.alreadyFailing).map((e) => e.test);

/**
 * Names from `failures` that do not appear in the transcript text. Terminal control sequences are removed
 * from the transcript first, because test runners such as vitest color the parts of a test name separately.
 */
export const failuresMissingFrom = (failures: readonly string[], transcript: string): string[] => {
  const plain = stripVTControlCharacters(transcript);
  return failures.filter((f) => !plain.includes(f.trim()));
};

export interface BaseTestsPromptInput {
  /** The configured test command, as the verify step ran it. */
  testCommand: string;
  baseSha: string;
  failures: readonly string[];
  evidenceDir: string;
  /** Names of the setup logs factory already ran in this checkout, as a relative path under the factory home, for context. */
  setupCommands: readonly string[];
}

/** The prompt of the small agent that reruns the failing tests on the base commit. */
export function buildBaseTestsPrompt(input: BaseTestsPromptInput): string {
  return [
    `You are checking which test failures were already there before this run's changes. The current directory is a clean checkout of the run's base commit ${input.baseSha}; it does not contain the run's changes.`,
    `The project's test command is: ${input.testCommand}`,
    "These tests failed when it ran on the run's changes:",
    ...input.failures.map((f) => `- ${f}`),
    "",
    "Run exactly these tests on this checkout and report, for each one, whether it fails here. Work out how to run a subset of the tests from the repo's own files (package.json scripts, the test runner's config, CLAUDE.md, AGENTS.md); read them before you run anything. If you cannot run only those tests, run the whole test command and read each listed test's result in its output. If the test runner is not set up, set it up the way the repo says to.",
    input.setupCommands.length > 0
      ? `Factory already ran the project's setup commands in this checkout: ${input.setupCommands.map((c) => `\`${c}\``).join(", ")}.`
      : "",
    `Run commands through the \`${SAVE_CHECK_TOOL}\` tool, so each log records the command and its exit code; name the logs with the prefix \`${BASE_LOG_PREFIX}\` (for example \`${BASE_LOG_PREFIX}tests.log\`). ${RESERVED_NAMES_DESCRIPTION}.`,
    `Do not edit files in the checkout. The evidence folder is ${input.evidenceDir}.`,
    "A test counts as failing on base only when you saw it fail there. If a test did not run or you could not tell, say so in its note and report failsOnBase as false. Finish with the structured report: one `results` entry per test listed above, with the test named exactly as listed.",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/** The evidence.md section for a comparison; the empty string when there is none. */
export function renderBaseComparison(comparison: BaseComparison | undefined, linkPrefix = ""): string[] {
  if (!comparison) return [];
  const cell = (t: string): string => t.replace(/\r?\n|\r/g, " ").replace(/[\\|[\]<>]/g, (c) => `\\${c}`);
  return [
    "## Test failures compared with base",
    "",
    `The test rerun exited ${comparison.exitCode}. Factory reran the failing tests on the base commit ${comparison.baseSha}.`,
    "",
    "| Test | Compared with base | Note |",
    "| --- | --- | --- |",
    ...comparison.entries.map((e) => `| ${cell(e.test)} | ${e.status} | ${cell(e.note) || "-"}${e.log ? ` (${cell(linkPrefix + e.log)})` : ""} |`),
    "",
    comparison.summary.trim() ? cell(comparison.summary.trim()) : "",
    "",
  ];
}
