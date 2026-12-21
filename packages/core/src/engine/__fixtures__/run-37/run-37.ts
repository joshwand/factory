import type { BaseComparison } from "../../base-tests.js";
import type { ReviewReport } from "../../review.js";
import type { PageResult, PageScenario } from "../../evidence-page.js";
import type { VerifyReport } from "../../verify-report.js";

/**
 * Run 37 (vsagent TASK-172) as the evidence step would receive it under the new report shapes.
 *
 * The run's stored verify report (state.db, step 232) has only pass or fail per item and no method or proof,
 * and its stored review (step 233) has no problems or decisions, because both predate the shapes this page
 * needs. This fixture is therefore built by hand from the facts in spikes/evidence-format/run-37-mockup.md and
 * the stored report's notes. The agents' wording is the mockup's; the statuses and methods are what the mockup's
 * Coverage table shows.
 */

const acItems: readonly string[] = [
  "daemon runs with `NODE_USE_SYSTEM_CA=1`",
  "host value, including `0`, passes through",
  "job and runner supervisors inherit",
  "unit test for the spawn env",
  "one probe log line per failure, deduplicated",
  "capi keeps message and cause; catalog and refresh log it",
  "no token in logs or errors",
  "tests for cause, timeout, 503, missing `endpoints.api`",
  "docs troubleshooting row",
];

type Status = VerifyReport["criteria"][number]["status"];
type Method = VerifyReport["criteria"][number]["method"];
const entry = (status: Status, method: Method, proof: string, extra: { qualifier?: string; note?: string } = {}) => {
  const fields = { method, proof, artifacts: [] as string[], note: extra.note ?? "" };
  if (status !== "qualified pass") return { ...fields, status };
  if (!extra.qualifier) throw new Error("A qualified pass needs a qualifier");
  return { ...fields, status, qualifier: extra.qualifier };
};

const criteria: VerifyReport["criteria"] = [
  { kind: "ac", number: 1, ...entry("qualified pass", "test", '`daemon-spawn-env.test.ts`: "turns on system certificates by default"', { qualifier: "not observed in the real app" }) },
  { kind: "ac", number: 2, ...entry("pass", "test", '"keeps a host value of %s unchanged" for `0` and `1`') },
  { kind: "ac", number: 3, ...entry("pass", "read", "`supervisor/client.ts:141` (no env); `job-supervisor.ts` `inheritedTlsEnv`") },
  { kind: "ac", number: 4, ...entry("pass", "test", "`ext-spawn-env.log`: 4 of 4") },
  { kind: "ac", number: 5, ...entry("pass", "test", "`copilot-inference.test.ts:441-442` asserts `kind=unavailable`, `cause=UNABLE_TO_GET_ISSUER_CERT_LOCALLY: …`") },
  { kind: "ac", number: 6, ...entry("pass", "test", "`copilot-capi.test.ts` cause preserved, catalog and refresh log tests") },
  { kind: "ac", number: 7, ...entry("pass", "test", "asserts the secret is absent, but the stub never sees the token") },
  { kind: "ac", number: 8, ...entry("pass", "test", "`copilot-inference.test.ts:436-468`") },
  { kind: "ac", number: 9, ...entry("pass", "read", "`docs/providers.md` hunk") },
  { kind: "dod", number: 1, ...entry("fail", "none", "", { note: "no `_memory/` change" }) },
  { kind: "dod", number: 2, ...entry("fail", "none", "", { note: "no `_memory/` change" }) },
];

const PLAN_EDGE_CASES = ["error with no cause", "non-Error thrown value", "cause that is a string", "signed-out probe logs nothing alarming"].map((c) => `Plan edge case: ${c}`);
const DESCRIPTION_CHECK = "Description: user-facing message tells causes apart";
const TEST_RERUN_CHECK = "Full test rerun: `pnpm -r test`";
const TEST_COMMAND = "pnpm -r test";

export const run37Report: VerifyReport = {
  writeUp: "Run 37 write-up (stored report, abridged).",
  driveGuidance: { found: false, source: "vsagent has no verification skill" },
  criteria,
  checks: [
    { name: DESCRIPTION_CHECK, ...entry("not reported", "none", "", { note: "message unchanged" }) },
    ...PLAN_EDGE_CASES.map((name) => ({ name, ...entry("not reported", "none", "") })),
    { name: TEST_RERUN_CHECK, ...entry("fail", "test", "6 failures", { note: "`full-test.log`" }) },
    { name: "Typecheck", ...entry("pass", "test", "`typecheck.log` empty") },
  ],
  walkthrough: [],
  stepVerdicts: [],
  decisions: [
    { severity: "yellow", text: "Only the supervisors get the setting, not the jobs they run", requirement: "AC 3: supervisors inherit the setting" },
    { severity: "green", text: "An empty-string `NODE_USE_SYSTEM_CA` is kept as-is", requirement: "AC 2: host value passes through unchanged" },
  ],
  testRun: { command: TEST_COMMAND, exitCode: 1, transcript: "full-test.log" },
};

const reviewProblem = (
  severity: "red" | "yellow" | "green",
  group: ReviewReport["problems"][number]["group"],
  title: string,
  requirements: string[],
  expected: string,
  actual: string,
  comments: string,
  proposedFix: string,
): ReviewReport["problems"][number] => ({ severity, group, next: group === "unobserved or weakly checked" ? "verify" : "fix", title, requirements, expected, actual, comments, proposedFix });

export const run37Review: ReviewReport = {
  threadVerdicts: [],
  summary: "Memory was not updated and one log case is missed.",
  review: "Run 37 review (hand-built from the mockup).",
  problems: [
    reviewProblem("red", "wrong or missing", "The run did not update memory", ["DoD 1: architecture reconciliation", "DoD 2: design reconciliation"], "`_memory/` updated, or a reason recorded.", "no change and no reason; `systemArchitecture.md` lines 23 and 39 are out of date.", "AGENTS.md bars memory edits from the worktree.", "the orchestrator updates memory on main before the task closes."),
    reviewProblem("yellow", "wrong or missing", "The daemon does not log a repeat failure after recovery", ["AC 5: one log line per probe failure"], "only identical repeats within 30 s are skipped.", "fail, recover, then the same failure within 30 s logs nothing.", "`lastProbeLog` is not cleared when a probe succeeds.", "clear it on success; one line."),
    reviewProblem("yellow", "incomplete", "Proxy failures still log no cause", ["AC 1: daemon trusts system certificates"], "TLS failures on the `/v1/messages` calls log the cause, as the probe does.", "`copilot-proxy.ts:531`, `:606`, `:650` log only `fetch failed`.", "AC 6 (capi keeps message and cause) asks for cause logging only on catalog and discovery, so the wording is met.", "follow-up task."),
    reviewProblem("yellow", "incomplete", "VS Code still shows the same error for every cause", [DESCRIPTION_CHECK], 'the description says the user-facing message "cannot tell these apart".', '"The GitHub Copilot API could not be reached" for every cause; the docs point to `daemon.log`.', "", "follow-up task."),
    reviewProblem("red", "unobserved or weakly checked", "No one observed the main user flow", ["Scenario A: Copilot session behind TLS inspection"], "daemon env shows `NODE_USE_SYSTEM_CA=1`, and a Copilot session replies.", "unit tests and code reading only.", "vsagent has no verification skill.", "check by hand; add a vsagent verification skill."),
    reviewProblem("yellow", "unobserved or weakly checked", "The verifier skipped the plan's edge cases", PLAN_EDGE_CASES, "results for an error with no cause, a non-Error throw, a string cause, a signed-out probe.", "no result for any of them.", "", "verifier runs them on the send-back."),
    reviewProblem("yellow", "unobserved or weakly checked", "The verifier did not compare test failures with base", [`Full test rerun: ${TEST_COMMAND}`], "the 6 extension failures marked as already failing on base, or new.", "called unrelated without a base run.", "", "factory runs them on base."),
    reviewProblem("green", "unobserved or weakly checked", "The no-token test cannot fail", ["AC 7: no token in logs or errors"], "a test that catches a leaked token.", "the fetch stub never sees the token.", "", "the stub echoes request headers into its error."),
    reviewProblem("green", "unobserved or weakly checked", "The job supervisor passthrough has no test", ["AC 3: supervisors inherit the setting"], "", "`inheritedTlsEnv` in `job-supervisor.ts` was checked by reading only.", "", "none; reading is enough for this change."),
  ],
  decisions: [
    { severity: "yellow", text: "Only the supervisors get the setting, not the jobs they run", requirement: "AC 3: supervisors inherit the setting", context: "Managed job children keep the scrubbed env." },
    { severity: "yellow", text: "The `daemon.log` line puts the full error chain before the cause", requirement: "AC 5: one log line per probe failure", context: "It reads `message=CopilotApiError: Copilot request failed: TypeError: fetch failed cause=…` (see Walkthrough, Scenario B)." },
    { severity: "green", text: "Error messages include the original `err.message`, clipped to 300 characters.", requirement: "not asked for", context: "" },
    { severity: "green", text: "`clip()` redacts any `Bearer …` text.", requirement: "not asked for", context: "" },
    { severity: "green", text: "The background refresh log is one string instead of `log(msg, {error})`.", requirement: "not asked for", context: "" },
    { severity: "green", text: "The existing `NODE_OPTIONS` scrubbing moved into `buildDaemonBaseEnv`.", requirement: "not asked for", context: "Behavior unchanged." },
  ],
};

export const run37BaseComparison: BaseComparison = {
  command: TEST_COMMAND,
  exitCode: 1,
  baseSha: "0000000000000000000000000000000000000000",
  summary: "",
  entries: ["packaging.test.ts a", "packaging.test.ts b", "packaging.test.ts c", "sidebar-view.test.ts a", "sidebar-view.test.ts b", "sidebar-view.test.ts c"].map((test) => ({
    test,
    status: "not checked on base" as const,
    note: "the base-tests step did not report on this test",
  })),
};

/** The result rows the evidence step stores for the report above, as the page reads them. */
export const run37Results: PageResult[] = [
  ...criteria.map((c, i): PageResult => ({
    kind: c.kind,
    number: c.number,
    name: null,
    text: c.kind === "ac" ? acItems[i]! : c.number === 1 ? "architecture reconciliation" : "design reconciliation",
    result: c.status === "fail" ? "fail" : "pass",
    artifacts: [],
    note: "",
  })),
  ...run37Report.checks.map((c): PageResult => ({
    kind: "check",
    number: null,
    name: c.name,
    text: c.name,
    result: c.status === "pass" ? "pass" : "fail",
    artifacts: [],
    note: "",
  })),
];

const frame = "frames/captured.log";
export const run37Walkthrough: PageScenario[] = [
  {
    scenario: "Scenario A: Copilot session behind TLS inspection",
    steps: [
      { notObserved: "the daemon's environment (`ps eww <pid>`) showing `NODE_USE_SYSTEM_CA=1`" },
      { notObserved: "the session view after the first reply" },
    ],
  },
  {
    scenario: "Scenario B: Copilot cannot be reached",
    steps: [{ notObserved: "the VS Code error" }, { frame }, { frame }],
  },
  { scenario: "Scenario C: The same failure repeats", steps: [{ frame }, { notObserved: "fail, recover, fail again within 30 s" }] },
];
