import { cp, lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { git } from "../git/exec.js";
import type { EvidenceResult, NewEvidenceResult, Step } from "../store/index.js";
import { isRelativeEvidencePath } from "./artifact-path.js";
import {
  CAPTURED_PREPARE_DIR,
  CLAIMS_MET,
  DECISIONS_INTRO,
  DECISION_DOT,
  DECISION_NOT_ASKED_FOR,
  EVIDENCE_DETAILS_SUMMARY,
  NO_REQUIREMENT_TEXT,
  PAGE_DOT_SEPARATOR,
  PROBLEMS_INTRO,
  PROBLEM_GROUP_HEADINGS,
  DECISION_SEVERITIES,
  OPERATOR_PROBLEMS_HEADING,
  STATEMENT_NEXT,
  FRAME_DROPPED_NOTE,
  HUNK_DROPPED_NOTE,
  NO_PROOF_NOTE,
  PROOF_REJECTED,
  STORED_AS_PASS,
  type ProofRejected,
  DIFF_STAT_FILE,
  EMPTY_LOG_NOTE,
  EVIDENCE_DIR,
  EVIDENCE_FILE,
  FACTORY_CAPTURE_DIR,
  FIRST_ROUND,
  GIT_LOG_FILE,
  GIT_STATUS_FILE,
  NO_RESULT_NOTE,
  RESERVED_ARTIFACT_NOTE,
  REVIEW_STANDING,
  RUNS_DIR,
  UNMATCHED_ITEM_NOTE,
  UNMATCHED_ITEM_TEXT,
  VERIFY_STATUS,
  roundFolderName,
  runPageUrl,
  type VerifyStatus,
} from "./constants.js";
import { renderBaseComparison, type BaseComparison } from "./base-tests.js";
import { BlockRun, prepareOutputDir } from "./prepare.js";
import type { NumberedItem } from "./task-items.js";
import { checkDiffHunk, hunkLabel } from "./diff-hunks.js";
import {
  buildCoverage,
  type ShouldChange,
  buildProblems,
  checkAfterMergeLines,
  computeScorecard,
  mergeDecisions,
  parseDiffStat,
  quoteProof,
  type PageDecision,
  type PageInput,
  type PageProblem,
  type PageResult,
  mergeProblems,
  withCarriedDecisions,
  withCarriedProblems,
} from "./evidence-page.js";
import type { ReviewReport, StoredReviewProblem } from "./review.js";
import type { ReportedEntry, VerifyReport } from "./verify-report.js";

const KIND_LABEL = { ac: "AC", dod: "DoD", check: "Check" } as const;
const LINE_BREAKS = /\r?\n|\r/g;
const MARKDOWN_SPECIALS = /[\\|[\]<>]/g;
const LINK_TARGET_PARENS = /[()]/g;
const BACKTICKS = /`/g;

/** Outcome of checking one artifact path a verify report cites. */
export type ArtifactCheck = { ok: true; path: string } | { ok: false; reason: string };

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === "ENOENT";

/**
 * The real path of the run's evidence folder, once it is known to be a plain folder at the expected
 * place under the factory home (not a symlink, and with no symlink above it). Creates it when missing.
 * Throws BlockRun when the folder or the run folder above it is a symlink.
 */
export async function trustedEvidenceFolder(factoryHome: string, runId: number, round: number = FIRST_ROUND): Promise<string> {
  const runFolder = path.join(factoryHome, RUNS_DIR, String(runId));
  const folder = path.join(runFolder, EVIDENCE_DIR);
  try {
    if ((await lstat(runFolder)).isSymbolicLink()) throw new BlockRun("the run folder is a symlink");
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  await mkdir(folder, { recursive: true });
  if ((await lstat(folder)).isSymbolicLink()) throw new BlockRun("the evidence folder is a symlink");
  const expected = path.join(await realpath(factoryHome), RUNS_DIR, String(runId), EVIDENCE_DIR);
  if ((await realpath(folder)) !== expected) throw new BlockRun("the evidence folder resolves outside its expected place");
  if (round === FIRST_ROUND) return expected;
  const roundFolder = path.join(folder, roundFolderName(round));
  await mkdir(roundFolder, { recursive: true });
  if ((await lstat(roundFolder)).isSymbolicLink()) throw new BlockRun("the round's evidence folder is a symlink");
  const expectedRound = path.join(expected, roundFolderName(round));
  if ((await realpath(roundFolder)) !== expectedRound) throw new BlockRun("the round's evidence folder resolves outside its expected place");
  return expectedRound;
}

/** True for the names factory writes in the evidence folder: evidence.md and everything under factory/. */
export function isReserved(relative: string): boolean {
  const normalized = relative.split(path.sep).join("/");
  return normalized === EVIDENCE_FILE || normalized === FACTORY_CAPTURE_DIR || normalized.startsWith(`${FACTORY_CAPTURE_DIR}/`);
}

/**
 * Checks a path cited by the verify report: relative, not one of factory's reserved names, a regular
 * file that exists and whose real path is strictly inside `root` (the real path of the evidence folder)
 * and not reserved either.
 */
export async function checkArtifact(root: string, cited: string): Promise<ArtifactCheck> {
  if (!isRelativeEvidencePath(cited)) return { ok: false, reason: "the path is not relative to the evidence folder" };
  const resolved = path.resolve(root, cited);
  if (!resolved.startsWith(root + path.sep)) return { ok: false, reason: "the path leaves the evidence folder" };
  if (isReserved(path.relative(root, resolved))) return { ok: false, reason: RESERVED_ARTIFACT_NOTE };
  let real: string;
  try {
    real = await realpath(resolved);
  } catch {
    return { ok: false, reason: "the file does not exist" };
  }
  if (!real.startsWith(root + path.sep)) return { ok: false, reason: "the path leaves the evidence folder" };
  if (isReserved(path.relative(root, real))) return { ok: false, reason: RESERVED_ARTIFACT_NOTE };
  if (!(await stat(real)).isFile()) return { ok: false, reason: "the path is not a regular file" };
  return { ok: true, path: path.relative(root, resolved).split(path.sep).join("/") };
}

/** What a report entry (a requirement or a check) says, for the judge. */
type Reported = Pick<ReportedEntry, "status" | "method" | "proof" | "artifacts" | "note"> & {
  qualifier?: string;
  diffHunks?: ReportedEntry["diffHunks"];
};

/** The run's worktree and base commit, which diff-hunk citations are checked against. */
export interface HunkContext {
  worktreePath: string;
  baseSha: string;
}

const NO_HUNK_CONTEXT_REASON = "there is no worktree to check it against";

/** The status, method and proof excerpt as note text; the stored result keeps only pass or fail. */
function detailNotes(reported: Reported): string[] {
  const notes: string[] = [];
  if (reported.status !== "pass" && reported.status !== "fail") {
    notes.push(`status: ${reported.status}${reported.qualifier?.trim() ? ` (${reported.qualifier.trim()})` : ""}`);
  }
  notes.push(`method: ${reported.method}`);
  if (reported.proof.trim()) notes.push(`proof: "${quoteProof(reported.proof)}"`);
  return notes;
}

/** A stored result with what the judge decided about the proof, which the statement rows keep. */
export type JudgedResult = NewEvidenceResult & {
  /** Why a claimed pass was turned into a fail, when it was. */
  proofRejected: ProofRejected | null;
  /** The diff hunks accepted as proof. */
  hunksAccepted: string[];
};

/**
 * Applies the proof rules to one reported entry: invalid artifacts and diff hunks are dropped with the
 * reason, and a claim of met with neither a valid artifact nor a valid hunk is a fail. A status other than
 * pass, qualified pass or not applicable is a fail; the status itself stays in the note. A check claimed
 * as met whose valid logs are all empty is a fail too, because it does not show the command ran.
 */
async function judge(
  root: string,
  reported: Reported,
  extraNotes: readonly string[] = [],
  artifactPrefix = "",
  hunks?: HunkContext,
  isCheck = false,
): Promise<Pick<JudgedResult, "result" | "artifacts" | "note" | "proofRejected" | "hunksAccepted">> {
  const valid: string[] = [];
  let allEmpty = true;
  const notes = reported.note.trim() ? [reported.note.trim()] : [];
  for (const cited of reported.artifacts) {
    const checked = await checkArtifact(root, cited);
    if (checked.ok) {
      const stored = `${artifactPrefix}${checked.path}`;
      if (!valid.includes(stored)) valid.push(stored);
      if ((await stat(path.join(root, checked.path))).size > 0) allEmpty = false;
    } else {
      notes.push(`artifact "${cited}" dropped: ${checked.reason}`);
    }
  }
  const validHunks: string[] = [];
  for (const hunk of reported.diffHunks ?? []) {
    const checked = hunks ? await checkDiffHunk(hunks.worktreePath, hunks.baseSha, hunk) : { ok: false as const, reason: NO_HUNK_CONTEXT_REASON };
    if (checked.ok) validHunks.push(hunkLabel(hunk));
    else notes.push(HUNK_DROPPED_NOTE(hunkLabel(hunk), checked.reason));
  }
  if (validHunks.length > 0) notes.push(`diff hunk accepted: ${validHunks.join(", ")}`);
  let result: NewEvidenceResult["result"] = STORED_AS_PASS.includes(reported.status) ? "pass" : "fail";
  let proofRejected: ProofRejected | null = null;
  if (CLAIMS_MET.includes(reported.status) && valid.length === 0 && validHunks.length === 0) {
    result = "fail";
    proofRejected = PROOF_REJECTED.noProof;
    notes.push(NO_PROOF_NOTE);
  } else if (CLAIMS_MET.includes(reported.status) && isCheck && valid.length > 0 && allEmpty) {
    // An empty log does not tell a clean run from no run: logs saved through factory always carry the command and exit code.
    result = "fail";
    proofRejected = PROOF_REJECTED.emptyLog;
    notes.push(EMPTY_LOG_NOTE);
  }
  return { result, artifacts: valid, note: [...notes, ...detailNotes(reported), ...extraNotes].join("; "), proofRejected, hunksAccepted: validHunks };
}

/**
 * The evidence results of a run: one per acceptance criterion and definition of done item of the task
 * (matched to the report by kind and number; the first entry wins and a duplicate is noted), one per
 * check in the report, and a fail for any report entry that names an item the task does not have. An
 * item the report leaves out, or every item when there is no report, fails with "no result reported".
 * Diff hunks the report cites are checked against `hunks`.
 */
export async function buildEvidenceResults(
  root: string,
  items: readonly NumberedItem[],
  report: VerifyReport | undefined,
  artifactPrefix = "",
  hunks?: HunkContext,
): Promise<JudgedResult[]> {
  const results: JudgedResult[] = [];
  const claimed = new Set<string>();
  const key = (kind: string, number: number) => `${kind}:${number}`;
  for (const item of items) {
    const entries = report?.criteria.filter((c) => c.kind === item.kind && c.number === item.number) ?? [];
    claimed.add(key(item.kind, item.number));
    const reported = entries[0];
    const duplicates = entries.length > 1 ? [`${entries.length - 1} duplicate report entry ignored`] : [];
    results.push({
      kind: item.kind,
      number: item.number,
      name: null,
      text: item.text,
      ...(reported
        ? await judge(root, reported, duplicates, artifactPrefix, hunks)
        : { result: "fail" as const, artifacts: [], note: NO_RESULT_NOTE, proofRejected: null, hunksAccepted: [] }),
    });
  }
  for (const entry of report?.criteria ?? []) {
    if (claimed.has(key(entry.kind, entry.number))) continue;
    claimed.add(key(entry.kind, entry.number));
    results.push({
      kind: entry.kind,
      number: entry.number,
      name: null,
      text: UNMATCHED_ITEM_TEXT,
      result: "fail",
      artifacts: [],
      note: UNMATCHED_ITEM_NOTE(entry.status, entry.note.trim()),
      proofRejected: null,
      hunksAccepted: [],
    });
  }
  for (const check of report?.checks ?? []) {
    results.push({ kind: "check", number: null, name: check.name, text: check.name, ...(await judge(root, check, [], artifactPrefix, hunks, true)) });
  }
  return results;
}

/** A walkthrough step after factory checked its frame file: a frame that exists, or what was not observed. */
export interface CheckedStep {
  step: string;
  caption: string;
  /** Path relative to the evidence folder, for a frame that exists. */
  frame?: string;
  /** What the frame needed to show, for a step with no usable frame. */
  notObserved?: string;
}
export interface CheckedScenario {
  scenario: string;
  spec: string;
  steps: CheckedStep[];
}

/**
 * Checks each frame the report cites the way artifacts are checked. A frame that is missing or not allowed
 * becomes Not observed, keeping the caption as what the frame needed to show and the reason it was dropped.
 */
export async function checkWalkthrough(root: string, report: VerifyReport | undefined): Promise<CheckedScenario[]> {
  const scenarios: CheckedScenario[] = [];
  for (const scenario of report?.walkthrough ?? []) {
    const steps: CheckedStep[] = [];
    for (const s of scenario.steps) {
      if (s.frame === undefined) {
        steps.push({ step: s.step, caption: s.caption, notObserved: s.notObserved ?? s.caption });
        continue;
      }
      const checked = await checkArtifact(root, s.frame);
      if (checked.ok) steps.push({ step: s.step, caption: s.caption, frame: checked.path });
      else steps.push({ step: s.step, caption: s.caption, notObserved: `${s.caption || s.step} (${FRAME_DROPPED_NOTE(s.frame, checked.reason)})` });
    }
    scenarios.push({ scenario: scenario.scenario, spec: scenario.spec, steps });
  }
  return scenarios;
}

/** Label of a result in the evidence.md table, such as "AC 2", "DoD 1" or `check "lint"`. */
export function resultLabel(r: Pick<NewEvidenceResult, "kind" | "number" | "name">): string {
  return r.kind === "check" ? `check "${r.name}"` : `${KIND_LABEL[r.kind]} ${r.number}`;
}

/** The final review of a run and how many automatic fix rounds it took to get there. */
export interface ReviewStanding {
  blocking: boolean;
  /** The reviewer's full markdown. */
  markdown: string;
  /** The review's structured problems and decisions; a review stored before they existed has none. */
  problems?: readonly (StoredReviewProblem & { id?: string })[];
  decisions?: readonly (ReviewReport["decisions"][number] & { id?: string })[];
  /** Automatic fix rounds used (rounds started from a review, not human send-backs). */
  fixRounds: number;
}

/** One sentence on where the review stands: clean, or still blocking (and whether fix rounds were available). */
export function reviewStandingLine(standing: Pick<ReviewStanding, "blocking" | "fixRounds">): string {
  if (!standing.blocking) return REVIEW_STANDING.clean(standing.fixRounds);
  return standing.fixRounds === 0 ? REVIEW_STANDING.blocksNoRounds : REVIEW_STANDING.blocksAfterRounds(standing.fixRounds);
}

export interface EvidenceNotesInput {
  results: readonly Pick<NewEvidenceResult, "kind" | "number" | "name" | "result">[];
  verify: VerifyStatus;
  webPort: number;
  projectSlug: string;
  taskId: string;
  runId: number;
  /** The final review; a blocking one is quoted in full so the notes carry what still blocks. */
  review?: ReviewStanding;
}

const VERIFY_NOTES_LINE: Readonly<Record<VerifyStatus, string | undefined>> = {
  [VERIFY_STATUS.ran]: undefined,
  [VERIFY_STATUS.missing]: "Verify has not run: no results were reported.",
  [VERIFY_STATUS.invalid]: "The verify report was invalid: no results were taken from it.",
};

/**
 * The text appended to the task notes: counts, failing items by kind and number (a check by its position
 * among the checks, never by its name, since the name is the agent's text) and the link to the run page.
 */
export function formatEvidenceNotes(input: EvidenceNotesInput): string {
  const checks = input.results.filter((r) => r.kind === "check");
  const failing = input.results
    .filter((r) => r.result === "fail")
    .map((r) => (r.kind === "check" ? `check ${checks.indexOf(r) + 1}` : `${KIND_LABEL[r.kind]} ${r.number}`));
  const failed = input.results.filter((r) => r.result === "fail").length;
  const verifyLine = VERIFY_NOTES_LINE[input.verify];
  return [
    `Evidence for run ${input.runId}: ${input.results.length - failed} pass, ${failed} fail`,
    ...(verifyLine ? [verifyLine] : []),
    ...(failing.length ? [`Failing: ${failing.join(", ")}`] : []),
    ...(input.review && (input.review.blocking || input.review.fixRounds > 0) ? [reviewStandingLine(input.review)] : []),
    ...(input.review?.blocking ? ["Final review:", input.review.markdown.trim()] : []),
    `Run page: ${runPageUrl(input.webPort, input.projectSlug, input.taskId, input.runId)}`,
  ].join("\n");
}

/** Path as a markdown link target: each segment percent-encoded (parentheses too), "/" kept. */
const linkTarget = (relative: string): string =>
  relative
    .split("/")
    .map((s) => encodeURIComponent(s).replace(LINK_TARGET_PARENS, (c) => (c === "(" ? "%28" : "%29")))
    .join("/");
/** Text for a table cell or link label: one line, with the characters markdown would act on escaped. */
const cell = (text: string): string => text.replace(LINE_BREAKS, " ").replace(MARKDOWN_SPECIALS, (c) => `\\${c}`);

/** What `captureFactoryFiles` wrote. */
export interface CapturedFiles {
  /** Paths relative to the evidence folder. */
  files: string[];
  /** Output of `git log --oneline` since the base commit. */
  gitLog: string;
  /** Output of `git diff --stat` for the same range. */
  diffStat: string;
}

/**
 * Writes what factory captured into `<evidence>/factory/`, replacing the folder: `git log --oneline`,
 * `git diff --stat` for the commits since the base commit, `git status --porcelain` for uncommitted
 * changes, and copies of the prepare step's setup logs (regular files only, links followed). The
 * folder is removed first, so a symlink planted there is removed, never followed.
 */
export async function captureFactoryFiles(options: {
  evidenceRoot: string;
  factoryHome: string;
  runId: number;
  worktreePath: string;
  baseSha: string;
}): Promise<CapturedFiles> {
  const dir = path.join(options.evidenceRoot, FACTORY_CAPTURE_DIR);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir);
  const range = `${options.baseSha}..HEAD`;
  const gitLog = await git(options.worktreePath, ["log", "--oneline", range]);
  const diffStat = await git(options.worktreePath, ["diff", "--stat", range]);
  const status = await git(options.worktreePath, ["status", "--porcelain"]);
  await writeFile(path.join(dir, GIT_LOG_FILE), gitLog);
  await writeFile(path.join(dir, DIFF_STAT_FILE), diffStat);
  await writeFile(path.join(dir, GIT_STATUS_FILE), status);
  const files = [GIT_LOG_FILE, DIFF_STAT_FILE, GIT_STATUS_FILE].map((f) => `${FACTORY_CAPTURE_DIR}/${f}`);
  const prepareDir = prepareOutputDir(options.factoryHome, options.runId);
  let names: string[] = [];
  try {
    names = (await readdir(prepareDir)).sort();
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  for (const name of names) {
    const source = path.join(prepareDir, name);
    const info = await stat(source).catch(() => undefined);
    if (!info?.isFile()) continue;
    await mkdir(path.join(dir, CAPTURED_PREPARE_DIR), { recursive: true });
    await cp(source, path.join(dir, CAPTURED_PREPARE_DIR, name), { dereference: true });
    files.push(`${FACTORY_CAPTURE_DIR}/${CAPTURED_PREPARE_DIR}/${name}`);
  }
  return { files, gitLog, diffStat };
}

/** Reads back what `captureFactoryFiles` wrote, for an evidence page rendered after the step that captured it. */
export async function readCapturedFiles(evidenceRoot: string): Promise<CapturedFiles> {
  const dir = path.join(evidenceRoot, FACTORY_CAPTURE_DIR);
  const read = async (name: string): Promise<string> => readFile(path.join(dir, name), "utf8").catch((err) => (isMissing(err) ? "" : Promise.reject(err)));
  const prepareDir = path.join(dir, CAPTURED_PREPARE_DIR);
  const names = (await readdir(prepareDir).catch((err) => (isMissing(err) ? [] : Promise.reject(err)))).sort();
  return {
    files: [GIT_LOG_FILE, DIFF_STAT_FILE, GIT_STATUS_FILE, ...names.map((n) => `${CAPTURED_PREPARE_DIR}/${n}`)].map((f) => `${FACTORY_CAPTURE_DIR}/${f}`),
    gitLog: await read(GIT_LOG_FILE),
    diffStat: await read(DIFF_STAT_FILE),
  };
}

export interface EvidenceMarkdownInput {
  task: { id: string; title: string };
  runId: number;
  projectSlug: string;
  /** Output of `git diff --stat` since the base commit, for the header's file and line counts. */
  diffStat?: string;
  branch: string | null;
  baseSha: string | null;
  /** Output of `git log --oneline` since the base commit. */
  gitLog: string;
  steps: readonly Pick<Step, "role" | "state" | "costUsd" | "durationMs" | "startedAt" | "endedAt">[];
  report: VerifyReport | undefined;
  /** The report's walkthrough with each frame checked. */
  walkthrough?: readonly CheckedScenario[];
  verify: VerifyStatus;
  results: readonly (Pick<EvidenceResult, "kind" | "number" | "name" | "text" | "result" | "artifacts" | "note"> & Pick<PageResult, "id" | "proofRejected" | "hunksAccepted">)[];
  /** The problems factory wrote itself, from a page built from statement rows; when set, none are derived from the report. */
  derivedProblems?: readonly PageProblem[];
  /** Problems and choices raised in earlier rounds that are still open; each shows once, with the round it was raised in. */
  carriedProblems?: readonly PageProblem[];
  carriedDecisions?: readonly PageDecision[];
  /** The shoulds this round shows as replaced or withdrawn. */
  shouldChanges?: readonly ShouldChange[];
  capturedFiles: readonly string[];
  /** How the verify rerun's failing tests compare with the base commit; shown as its own section. */
  baseComparison?: BaseComparison;
  /** The method the approved plan expected for each numbered item, keyed "AC 3" or "DoD 1"; a pass by a weaker method shows as weak. */
  plannedMethods?: PageInput["plannedMethods"];
  /** The round's review, with where it stands; shown as its own section. */
  review?: ReviewStanding;
  /** Prefix for the links this function builds from the report and the captured files (results carry their own paths); empty for the round's own folder. */
  linkPrefix?: string;
  /** Links to the earlier rounds' evidence, as paths relative to the folder evidence.md is in. */
  earlierRounds?: readonly { round: number; link: string }[];
}

const stepDuration = (s: EvidenceMarkdownInput["steps"][number]): string => {
  const ms = s.durationMs ?? (s.startedAt !== null && s.endedAt !== null ? s.endedAt - s.startedAt : null);
  return ms === null ? "-" : `${(ms / 1000).toFixed(1)} s`;
};

const WRITE_UP_FALLBACK: Readonly<Record<VerifyStatus, string>> = {
  [VERIFY_STATUS.ran]: "(the write-up is empty)",
  [VERIFY_STATUS.missing]: "Verify has not run, so there is no write-up.",
  [VERIFY_STATUS.invalid]: "The verify report was invalid, so there is no write-up.",
};

/** The walkthrough section: one table per scenario with a frame link or Not observed for each step. */
function walkthroughLines(scenarios: readonly CheckedScenario[], prefix: string): string[] {
  if (scenarios.length === 0) return [];
  return [
    "## Walkthrough",
    "",
    ...scenarios.flatMap((sc) => [
      `### ${cell(sc.scenario)}`,
      "",
      cell(sc.spec),
      "",
      "| Step | Frame | Caption |",
      "| --- | --- | --- |",
      ...sc.steps.map((s) => {
        const frame = s.frame !== undefined ? `[${cell(prefix + s.frame)}](${linkTarget(prefix + s.frame)})` : `**Not observed**: ${cell(s.notObserved ?? "")}`;
        return `| ${cell(s.step)} | ${frame} | ${cell(s.caption) || "-"} |`;
      }),
      "",
    ]),
  ];
}

/** The statement ids shown after a title or requirement, each as inline code and led by a space; nothing when there are none. */
const idTokens = (ids: readonly string[] | undefined, raisedInRound?: number): string =>
  (ids ?? []).map((id) => ` \`${id}\``).join("") + (raisedInRound === undefined ? "" : ` (raised in round ${raisedInRound})`);

/** What a newer version of a problem or choice says it replaces, led by a space; nothing for one that replaces nothing. */
const replacesToken = (replaces: readonly string[] | undefined): string => (replaces?.length ? ` (replaces ${replaces.map((r) => `\`${r}\``).join(", ")})` : "");

/** One problem as a block: dot, bold title, requirements, then expected, actual, comments and the proposed fix. */
function problemLines(p: PageProblem): string[] {
  const requirements = p.requirements.length > 0 ? p.requirements.map(cell).join(", ") : NO_REQUIREMENT_TEXT;
  return [
    `${DECISION_DOT[p.severity]} **${cell(p.title)}**${idTokens(p.ids, p.raisedInRound)}${replacesToken(p.replaces)}${PAGE_DOT_SEPARATOR}${requirements}`,
    "",
    ...(p.expected ? [`- Expected: ${cell(p.expected)}`] : []),
    `- Actual: ${cell(p.actual) || "-"}`,
    ...(p.comments.length > 0 ? [`- Comments: ${p.comments.map(cell).join(" ")}`] : []),
    `- Proposed fix: ${cell(p.proposedFix) || "-"}`,
    "",
  ];
}

/** The Problems section: left out when there are none, and each group left out when empty. */
function problemsLines(problems: readonly PageProblem[]): string[] {
  if (problems.length === 0) return [];
  const forOperator = problems
    .filter((p) => p.next === STATEMENT_NEXT.operator)
    .map((p, i) => ({ p, i }))
    .sort((a, b) => DECISION_SEVERITIES.indexOf(a.p.severity) - DECISION_SEVERITIES.indexOf(b.p.severity) || a.i - b.i)
    .map(({ p }) => p);
  const others = problems.filter((p) => p.next !== STATEMENT_NEXT.operator);
  return [
    "## Problems",
    "",
    PROBLEMS_INTRO,
    "",
    ...(forOperator.length > 0 ? [`### ${OPERATOR_PROBLEMS_HEADING}`, "", ...forOperator.flatMap(problemLines)] : []),
    ...(Object.keys(PROBLEM_GROUP_HEADINGS) as (keyof typeof PROBLEM_GROUP_HEADINGS)[]).flatMap((group) => {
      const inGroup = others.filter((p) => p.group === group);
      return inGroup.length === 0 ? [] : [`### ${PROBLEM_GROUP_HEADINGS[group]}`, "", ...inGroup.flatMap(problemLines)];
    }),
  ];
}

/** The Decisions section, one bullet each; nothing when neither report lists any. */
function decisionLines(decisions: ReturnType<typeof mergeDecisions>): string[] {
  if (decisions.length === 0) return [];
  return [
    "## Decisions the agent made",
    "",
    DECISIONS_INTRO,
    "",
    ...decisions.map((d) => {
      const requirement = d.requirement ? cell(d.requirement) : DECISION_NOT_ASKED_FOR.replace(/\.$/, "");
      return `- ${DECISION_DOT[d.severity]} **${cell(d.text)}**${idTokens(d.ids, d.raisedInRound)}${replacesToken(d.replaces)}${PAGE_DOT_SEPARATOR}${requirement}.${d.context ? ` ${cell(d.context)}` : ""}`;
    }),
    "",
  ];
}

/** The Coverage section: one row per requirement and check. */
function coverageLines(rows: ReturnType<typeof buildCoverage>): string[] {
  if (rows.length === 0) return [];
  return [
    "## Coverage",
    "",
    "| Requirement | Status | Method | Proof | Review |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${cell(r.requirement)}${idTokens(r.id ? [r.id] : [])} | ${r.dot} ${cell(r.status)} | ${r.method} | ${cell(r.proof)} | ${cell(r.review)} |`),
    "",
  ];
}

/** The collapsed block: verify write-up, test rerun, base comparison, review, steps and cost, results, captured files and earlier rounds. */
function narrativeLines(input: EvidenceMarkdownInput, prefix: string): string[] {
  const commits = input.gitLog.split("\n").filter((l) => l.trim() !== "");
  return [
    "<details>",
    `<summary>${EVIDENCE_DETAILS_SUMMARY}</summary>`,
    "",
    "## Factory facts",
    "",
    `- Branch: ${input.branch ?? "(none)"}`,
    `- Base commit: ${input.baseSha ?? "(none)"}`,
    `- Commits: ${commits.length}`,
    ...commits.map((c) => `  - ${c}`),
    "",
    "| Step | State | Duration | Cost |",
    "| --- | --- | --- | --- |",
    ...input.steps.map((s) => `| ${s.role} | ${s.state} | ${stepDuration(s)} | ${s.costUsd === null ? "-" : `$${s.costUsd.toFixed(4)}`} |`),
    "",
    "## Verify write-up",
    "",
    input.report?.writeUp.trim() || WRITE_UP_FALLBACK[input.verify],
    "",
    ...(input.report?.testRun
      ? [
          "## Test rerun",
          "",
          `- Command: \`${input.report.testRun.command.replace(LINE_BREAKS, " ").replace(BACKTICKS, "'")}\``,
          `- Exit code: ${input.report.testRun.exitCode}`,
          `- Transcript: [${cell(prefix + input.report.testRun.transcript)}](${linkTarget(prefix + input.report.testRun.transcript)})`,
          "",
        ]
      : []),
    ...renderBaseComparison(input.baseComparison, prefix),
    ...(input.review
      ? ["## Review", "", reviewStandingLine(input.review), "", input.review.markdown.trim() || "(the review is empty)", ""]
      : []),
    "## Results",
    "",
    "| Item | Result | Artifacts | Note |",
    "| --- | --- | --- | --- |",
    ...input.results.map((r) => {
      const artifacts = r.artifacts.map((a) => `[${cell(a)}](${linkTarget(a)})`).join(", ") || "-";
      const item = r.kind === "check" ? resultLabel(r) : `${resultLabel(r)}: ${r.text}`;
      return `| ${cell(item)} | ${r.result} | ${artifacts} | ${cell(r.note) || "-"} |`;
    }),
    "",
    "## Captured by factory",
    "",
    ...input.capturedFiles.map((f) => `- [${cell(prefix + f)}](${linkTarget(prefix + f)})`),
    "",
    ...(input.earlierRounds
      ? [
          "## Earlier rounds",
          "",
          "Round 1's files are in this evidence folder; each later round's files are in its own round-N folder.",
          "",
          ...input.earlierRounds.map((r) => `- [Round ${r.round}](${linkTarget(r.link)})`),
          "",
        ]
      : []),
    "</details>",
    "",
  ];
}

type PageInputSource = Pick<EvidenceMarkdownInput, "report" | "verify" | "review" | "results" | "walkthrough" | "baseComparison" | "shouldChanges" | "plannedMethods">;

function pageInputOf(input: PageInputSource): PageInput {
  return {
    report: input.report,
    verify: input.verify,
    review: input.review && { problems: input.review.problems ?? [], decisions: input.review.decisions ?? [] },
    results: input.results,
    walkthrough: input.walkthrough ?? [],
    baseComparison: input.baseComparison,
    ...(input.shouldChanges ? { shouldChanges: input.shouldChanges } : {}),
    ...(input.plannedMethods ? { plannedMethods: input.plannedMethods } : {}),
  };
}

/** The lines the page's Check after merge section shows for this input; each becomes a follow-up task on merge. */
export function checkAfterMergeLinesOf(input: PageInputSource): { requirements: string[]; check: string }[] {
  return checkAfterMergeLines(buildProblems(pageInputOf(input)));
}

/**
 * The evidence.md the web app renders, in the order of evidence-presentation.md: header, scorecard, problems,
 * check after merge, decisions, walkthrough, coverage, then one collapsed block of narrative and factory facts.
 * Verify's and review's output is merged and never attributed. Links are relative to the evidence folder.
 */
export function renderEvidenceMarkdown(input: EvidenceMarkdownInput): string {
  const prefix = input.linkPrefix ?? "";
  const page = pageInputOf(input);
  const problems = withCarriedProblems(input.derivedProblems ? mergeProblems(page, input.derivedProblems) : buildProblems(page), input.carriedProblems ?? []);
  const decisions = withCarriedDecisions(mergeDecisions(input.report, page.review), input.carriedDecisions ?? []);
  const scorecard = computeScorecard(problems, decisions);
  const afterMerge = checkAfterMergeLines(problems);
  const commits = input.gitLog.split("\n").filter((l) => l.trim() !== "").length;
  const size = input.diffStat ? parseDiffStat(input.diffStat) : undefined;
  const header = [
    `Run ${input.runId}`,
    cell(input.projectSlug),
    `branch \`${(input.branch ?? "(none)").replace(BACKTICKS, "'")}\``,
    `${commits} commit${commits === 1 ? "" : "s"}`,
    ...(size ? [`${size.files} file${size.files === 1 ? "" : "s"}, +${size.added} / -${size.removed}`] : []),
  ].join(PAGE_DOT_SEPARATOR);
  const lines = [
    `# ${cell(input.task.id)}: ${cell(input.task.title)}`,
    "",
    header,
    "",
    `| ${scorecard.map((c) => c.name).join(" | ")} |`,
    `| ${scorecard.map(() => "---").join(" | ")} |`,
    `| ${scorecard.map((c) => cell(c.text)).join(" | ")} |`,
    "",
    ...problemsLines(problems),
    ...(afterMerge.length > 0
      ? [
          "## Check after merge",
          "",
          ...afterMerge.map((a) => `- **${a.requirements.length > 0 ? a.requirements.map(cell).join(", ") : NO_REQUIREMENT_TEXT}**: ${cell(a.check)}`),
          "",
        ]
      : []),
    ...decisionLines(decisions),
    ...walkthroughLines(input.walkthrough ?? [], prefix),
    ...coverageLines(buildCoverage(page, problems)),
    ...narrativeLines(input, prefix),
  ];
  return lines.join("\n");
}

/** Writes evidence.md in the evidence folder; a symlink at that name is removed, never written through. */
export async function writeEvidenceFile(evidenceRoot: string, markdown: string): Promise<void> {
  const file = path.join(evidenceRoot, EVIDENCE_FILE);
  await rm(file, { force: true });
  await writeFile(file, markdown, { flag: "wx" });
}
