import { cp, lstat, mkdir, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { git } from "../git/exec.js";
import type { EvidenceResult, NewEvidenceResult, Step } from "../store/index.js";
import {
  CAPTURED_PREPARE_DIR,
  DIFF_STAT_FILE,
  EVIDENCE_DIR,
  EVIDENCE_FILE,
  FACTORY_CAPTURE_DIR,
  GIT_LOG_FILE,
  NO_RESULT_NOTE,
  RUNS_DIR,
  UNMATCHED_ITEM_TEXT,
  runPageUrl,
} from "./constants.js";
import { BlockRun, prepareOutputDir } from "./prepare.js";
import type { VerifyReport } from "./verify-report.js";

const NUL = "\0";
const BACKSLASH = "\\";
const KIND_LABEL = { ac: "AC", dod: "DoD", check: "Check" } as const;
const TABLE_CELL_BREAK = /\r?\n/g;
const TABLE_PIPE = /\|/g;

/** Outcome of checking one artifact path a verify report cites. */
export type ArtifactCheck = { ok: true; path: string } | { ok: false; reason: string };

/**
 * The real path of the run's evidence folder, once it is known to be a plain folder at the expected
 * place under the factory home (not a symlink, and with no symlink above it). Creates it when missing.
 * Throws BlockRun when the folder or a folder above it has been replaced by a symlink.
 */
export async function trustedEvidenceFolder(factoryHome: string, runId: number): Promise<string> {
  const folder = path.join(factoryHome, RUNS_DIR, String(runId), EVIDENCE_DIR);
  await mkdir(folder, { recursive: true });
  if ((await lstat(folder)).isSymbolicLink()) throw new BlockRun("the evidence folder is a symlink");
  const expected = path.join(await realpath(factoryHome), RUNS_DIR, String(runId), EVIDENCE_DIR);
  if ((await realpath(folder)) !== expected) throw new BlockRun("the evidence folder resolves outside its expected place");
  return expected;
}

/**
 * Checks a path cited by the verify report: relative, no NUL or backslash, a regular file that exists
 * and whose real path is strictly inside `root` (the real path of the evidence folder).
 */
export async function checkArtifact(root: string, cited: string): Promise<ArtifactCheck> {
  if (cited.length === 0 || path.isAbsolute(cited) || cited.startsWith("~") || cited.includes(NUL) || cited.includes(BACKSLASH)) {
    return { ok: false, reason: "the path is not relative to the evidence folder" };
  }
  const resolved = path.resolve(root, cited);
  if (!resolved.startsWith(root + path.sep)) return { ok: false, reason: "the path leaves the evidence folder" };
  let real: string;
  try {
    real = await realpath(resolved);
  } catch {
    return { ok: false, reason: "the file does not exist" };
  }
  if (!real.startsWith(root + path.sep)) return { ok: false, reason: "the path leaves the evidence folder" };
  if (!(await stat(real)).isFile()) return { ok: false, reason: "the path is not a regular file" };
  return { ok: true, path: path.relative(root, resolved).split(path.sep).join("/") };
}

/** The numbered items of a task that need a verdict. */
export interface TaskItems {
  acceptanceCriteria: readonly string[];
  definitionOfDone: readonly string[];
}

interface Reported {
  result: "pass" | "fail";
  artifacts: readonly string[];
  note: string;
}

/** Applies the artifact rules to one reported verdict: invalid artifacts are dropped with the reason, a pass with none left is a fail. */
async function judge(root: string, reported: Reported): Promise<Pick<NewEvidenceResult, "result" | "artifacts" | "note">> {
  const valid: string[] = [];
  const notes = reported.note.trim() ? [reported.note.trim()] : [];
  for (const cited of reported.artifacts) {
    const checked = await checkArtifact(root, cited);
    if (checked.ok) {
      if (!valid.includes(checked.path)) valid.push(checked.path);
    } else {
      notes.push(`artifact "${cited}" dropped: ${checked.reason}`);
    }
  }
  let result = reported.result;
  if (result === "pass" && valid.length === 0) {
    result = "fail";
    notes.push("reported as pass but cites no valid artifact");
  }
  return { result, artifacts: valid, note: notes.join("; ") };
}

/**
 * The evidence results of a run: one per acceptance criterion and definition of done item of the task
 * (text as of now, matched to the report by kind and number), one per check in the report, and one for
 * any report entry that names an item the task does not have. An item the report leaves out, or every
 * item when there is no report, fails with "no result reported".
 */
export async function buildEvidenceResults(
  root: string,
  task: TaskItems,
  report: VerifyReport | undefined,
): Promise<NewEvidenceResult[]> {
  const results: NewEvidenceResult[] = [];
  const claimed = new Set<string>();
  const key = (kind: string, number: number) => `${kind}:${number}`;
  const groups = [
    { kind: "ac" as const, texts: task.acceptanceCriteria },
    { kind: "dod" as const, texts: task.definitionOfDone },
  ];
  for (const { kind, texts } of groups) {
    for (const [index, text] of texts.entries()) {
      const number = index + 1;
      const reported = report?.criteria.find((c) => c.kind === kind && c.number === number);
      claimed.add(key(kind, number));
      results.push({
        kind,
        number,
        name: null,
        text,
        ...(reported ? await judge(root, reported) : { result: "fail" as const, artifacts: [], note: NO_RESULT_NOTE }),
      });
    }
  }
  for (const entry of report?.criteria ?? []) {
    if (claimed.has(key(entry.kind, entry.number))) continue;
    claimed.add(key(entry.kind, entry.number));
    results.push({ kind: entry.kind, number: entry.number, name: null, text: UNMATCHED_ITEM_TEXT, ...(await judge(root, entry)) });
  }
  for (const check of report?.checks ?? []) {
    results.push({ kind: "check", number: null, name: check.name, text: check.name, ...(await judge(root, check)) });
  }
  return results;
}

/** Label of a result in tables and notes, such as "AC 2", "DoD 1" or `check "lint"`. */
export function resultLabel(r: Pick<NewEvidenceResult, "kind" | "number" | "name">): string {
  return r.kind === "check" ? `check "${r.name}"` : `${KIND_LABEL[r.kind]} ${r.number}`;
}

export interface EvidenceNotesInput {
  results: readonly Pick<NewEvidenceResult, "kind" | "number" | "name" | "result">[];
  verifyRan: boolean;
  webPort: number;
  projectSlug: string;
  taskId: string;
  runId: number;
}

/** The text appended to the task notes: counts, failing items by kind and number, and the link to the run page. Holds no file paths. */
export function formatEvidenceNotes(input: EvidenceNotesInput): string {
  const failing = input.results.filter((r) => r.result === "fail");
  const passing = input.results.length - failing.length;
  return [
    `Evidence for run ${input.runId}: ${passing} pass, ${failing.length} fail`,
    ...(input.verifyRan ? [] : ["Verify has not run: no results were reported."]),
    ...(failing.length ? [`Failing: ${failing.map(resultLabel).join(", ")}`] : []),
    `Run page: ${runPageUrl(input.webPort, input.projectSlug, input.taskId, input.runId)}`,
  ].join("\n");
}

/** Path as a markdown link target: each segment percent-encoded, "/" kept. */
const linkTarget = (relative: string): string => relative.split("/").map(encodeURIComponent).join("/");
const cell = (text: string): string => text.replace(TABLE_CELL_BREAK, " ").replace(TABLE_PIPE, "\\|");

export interface CapturedFiles {
  /** Paths relative to the evidence folder. */
  files: string[];
}

/**
 * Writes what factory captured into `<evidence>/factory/`, replacing the folder: `git log --oneline` and
 * `git diff --stat` for the commits since the base commit, and copies of the prepare step's setup logs.
 * The folder is removed first, so a symlink planted there is removed, never followed.
 */
export async function captureFactoryFiles(options: {
  evidenceRoot: string;
  factoryHome: string;
  runId: number;
  worktreePath: string;
  baseSha: string;
}): Promise<CapturedFiles & { gitLog: string }> {
  const dir = path.join(options.evidenceRoot, FACTORY_CAPTURE_DIR);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir);
  const range = `${options.baseSha}..HEAD`;
  const gitLog = await git(options.worktreePath, ["log", "--oneline", range]);
  const diffStat = await git(options.worktreePath, ["diff", "--stat", range]);
  await writeFile(path.join(dir, GIT_LOG_FILE), gitLog);
  await writeFile(path.join(dir, DIFF_STAT_FILE), diffStat);
  const files = [GIT_LOG_FILE, DIFF_STAT_FILE].map((f) => `${FACTORY_CAPTURE_DIR}/${f}`);
  const prepareDir = prepareOutputDir(options.factoryHome, options.runId);
  let logs: string[] = [];
  try {
    logs = (await readdir(prepareDir)).sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (logs.length > 0) await mkdir(path.join(dir, CAPTURED_PREPARE_DIR));
  for (const name of logs) {
    await cp(path.join(prepareDir, name), path.join(dir, CAPTURED_PREPARE_DIR, name));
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
  results: readonly Pick<EvidenceResult, "kind" | "number" | "name" | "text" | "result" | "artifacts" | "note">[];
  capturedFiles: readonly string[];
}

const stepDuration = (s: EvidenceMarkdownInput["steps"][number]): string => {
  const ms = s.durationMs ?? (s.startedAt !== null && s.endedAt !== null ? s.endedAt - s.startedAt : null);
  return ms === null ? "-" : `${(ms / 1000).toFixed(1)} s`;
};

/** The evidence.md the web app renders: factory facts, the verify write-up, a results table with artifact links, then the captured files. Links are relative to the evidence folder. */
export function renderEvidenceMarkdown(input: EvidenceMarkdownInput): string {
  const commits = input.gitLog.split("\n").filter((l) => l.trim() !== "");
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
    input.report ? input.report.writeUp.trim() || "(the write-up is empty)" : "Verify has not run, so there is no write-up.",
    "",
    "## Results",
    "",
    "| Item | Result | Artifacts | Note |",
    "| --- | --- | --- | --- |",
    ...input.results.map((r) => {
      const artifacts = r.artifacts.map((a) => `[${cell(a)}](${linkTarget(a)})`).join(", ") || "-";
      return `| ${cell(`${resultLabel(r)}: ${r.text}`)} | ${r.result} | ${artifacts} | ${cell(r.note) || "-"} |`;
    }),
    "",
    "## Captured by factory",
    "",
    ...input.capturedFiles.map((f) => `- [${f}](${linkTarget(f)})`),
    "",
  ];
  return lines.join("\n");
}

/** Writes evidence.md in the evidence folder; a symlink at that name is removed, never written through. */
export async function writeEvidenceFile(evidenceRoot: string, markdown: string): Promise<void> {
  const file = path.join(evidenceRoot, EVIDENCE_FILE);
  await rm(file, { force: true });
  await writeFile(file, markdown, { flag: "wx" });
}
