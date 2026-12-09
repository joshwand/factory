import { cp, lstat, mkdir, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { git } from "../git/exec.js";
import type { EvidenceResult, NewEvidenceResult, Step } from "../store/index.js";
import { isRelativeEvidencePath } from "./artifact-path.js";
import {
  CAPTURED_PREPARE_DIR,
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
import type { VerifyReport } from "./verify-report.js";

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

interface Reported {
  result: "pass" | "fail";
  artifacts: readonly string[];
  note: string;
}

/** Applies the artifact rules to one reported verdict: invalid artifacts are dropped with the reason, a pass with none left is a fail. */
async function judge(
  root: string,
  reported: Reported,
  extraNotes: readonly string[] = [],
  artifactPrefix = "",
  isCheck = false,
): Promise<Pick<NewEvidenceResult, "result" | "artifacts" | "note">> {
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
  let result = reported.result;
  if (result === "pass" && valid.length === 0) {
    result = "fail";
    notes.push("reported as pass but cites no valid artifact");
  } else if (result === "pass" && isCheck && allEmpty) {
    // An empty log does not tell a clean run from no run: logs saved through factory always carry the command and exit code.
    result = "fail";
    notes.push(EMPTY_LOG_NOTE);
  }
  return { result, artifacts: valid, note: [...notes, ...extraNotes].join("; ") };
}

/**
 * The evidence results of a run: one per acceptance criterion and definition of done item of the task
 * (matched to the report by kind and number; the first entry wins and a duplicate is noted), one per
 * check in the report, and a fail for any report entry that names an item the task does not have. An
 * item the report leaves out, or every item when there is no report, fails with "no result reported".
 */
export async function buildEvidenceResults(
  root: string,
  items: readonly NumberedItem[],
  report: VerifyReport | undefined,
  artifactPrefix = "",
): Promise<NewEvidenceResult[]> {
  const results: NewEvidenceResult[] = [];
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
      ...(reported ? await judge(root, reported, duplicates, artifactPrefix) : { result: "fail" as const, artifacts: [], note: NO_RESULT_NOTE }),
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
      note: UNMATCHED_ITEM_NOTE(entry.result, entry.note.trim()),
    });
  }
  for (const check of report?.checks ?? []) {
    results.push({ kind: "check", number: null, name: check.name, text: check.name, ...(await judge(root, check, [], artifactPrefix, true)) });
  }
  return results;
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
  return { files, gitLog };
}

export interface EvidenceMarkdownInput {
  task: { id: string; title: string };
  branch: string | null;
  baseSha: string | null;
  /** Output of `git log --oneline` since the base commit. */
  gitLog: string;
  steps: readonly Pick<Step, "role" | "state" | "costUsd" | "durationMs" | "startedAt" | "endedAt">[];
  report: VerifyReport | undefined;
  verify: VerifyStatus;
  results: readonly Pick<EvidenceResult, "kind" | "number" | "name" | "text" | "result" | "artifacts" | "note">[];
  capturedFiles: readonly string[];
  /** How the verify rerun's failing tests compare with the base commit; shown as its own section. */
  baseComparison?: BaseComparison;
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

/** The evidence.md the web app renders: factory facts, the verify write-up, a results table with artifact links, then the captured files. Links are relative to the evidence folder. */
export function renderEvidenceMarkdown(input: EvidenceMarkdownInput): string {
  const commits = input.gitLog.split("\n").filter((l) => l.trim() !== "");
  const prefix = input.linkPrefix ?? "";
  const lines = [
    `# Evidence for ${input.task.id}: ${input.task.title}`,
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
  ];
  return lines.join("\n");
}

/** Writes evidence.md in the evidence folder; a symlink at that name is removed, never written through. */
export async function writeEvidenceFile(evidenceRoot: string, markdown: string): Promise<void> {
  const file = path.join(evidenceRoot, EVIDENCE_FILE);
  await rm(file, { force: true });
  await writeFile(file, markdown, { flag: "wx" });
}
