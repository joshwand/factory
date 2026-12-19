import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { DEFAULT_HOME_DIRNAME, EVIDENCE_DIR, RUNS_DIR, Store, openDatabaseReadOnly } from "@factory/core";

/**
 * Recorded runs for the docs screenshots. `exportFixture` copies the rows and evidence files of a scratch factoryd's
 * runs into a folder with machine paths replaced by placeholders; `loadFixture` puts them into another scratch home.
 * Neither call starts an agent: the rows are inserted while no daemon runs on the target home.
 */

export const FIXTURE_FORMAT_VERSION = 1;
export const FIXTURE_ROWS_FILENAME = "rows.json";
export const FIXTURE_EVIDENCE_DIR = "evidence";
export const STATE_DB_NAME = "state.db";

/** Placeholders written in place of the recording's paths. */
export const PLACEHOLDER_HOME = "@FACTORY_HOME@";
export const PLACEHOLDER_PROJECT = "@PROJECT@";
export const PLACEHOLDER_SCRATCH_ROOT = "@SCRATCH_ROOT@";

/** Tables copied, parents before children. `events` is handled apart: its ids are not kept. */
const RUN_TABLES = ["runs", "steps", "review_findings", "decisions", "questions", "evidence_results", "resumes"] as const;
const EVENTS_TABLE = "events";
const HOLDS_TABLE = "task_holds";
/** Columns holding a project id; the loader points them at the target store's project. */
const PROJECT_COLUMN = "project_id";
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([".md", ".txt", ".log", ".patch", ".diff", ".html", ".htm", ".json"]);
/** Text that must not survive in an exported fixture: a machine path of the recording. */
const LEAK_PATTERNS: readonly RegExp[] = [/\/Users\//, /\/tmp\/verify-factory/, /\/private\/(var|tmp)\//, /\/home\/[a-z]/];
const TIMESTAMP_COLUMNS: readonly string[] = ["updated_at", "ended_at", "started_at", "created_at", "asked_at", "replied_at", "at"];

export type Row = Record<string, string | number | null>;

export interface FixtureRows {
  formatVersion: number;
  /** The project's directory name in the recording. */
  slug: string;
  /** Latest timestamp in the recording; a screenshot run fixes the browser clock to it. */
  referenceTime: number;
  tables: Record<string, Row[]>;
}

export class FixtureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FixtureError";
  }
}

/** Throws when home is the user's own factory home (`<homeDir>/.factory`, compared by real path). */
export function assertScratchHome(home: string, homeDir: string = homedir()): void {
  const resolve = (p: string): string => {
    try {
      return realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  if (resolve(home) === resolve(path.join(homeDir, DEFAULT_HOME_DIRNAME))) {
    throw new FixtureError(`${home} is the user's own factory home; refusing to touch it`);
  }
}

type Replacement = readonly [from: string, to: string];

function realPath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/** Each path in its real form (macOS /tmp is /private/tmp, which agents print) before its given form, so no prefix is left behind. */
function pathReplacements(pairs: readonly Replacement[]): Replacement[] {
  const real = pairs.map(([from, to]): Replacement => [realPath(from), to]).filter(([from], i) => from !== pairs[i]![0]);
  return [...real, ...pairs];
}

function substitute(text: string, replacements: readonly Replacement[]): string {
  return replacements.reduce((acc, [from, to]) => acc.split(from).join(to), text);
}

function mapStrings(row: Row, replacements: readonly Replacement[]): Row {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" ? substitute(v, replacements) : v]));
}

function leaks(text: string): string | undefined {
  return LEAK_PATTERNS.find((p) => p.test(text))?.source;
}

function listFiles(dir: string, rel = ""): string[] {
  return readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
    const next = path.join(rel, entry.name);
    return entry.isDirectory() ? listFiles(dir, next) : [next];
  });
}

export interface ExportOptions {
  /** The scratch factory home that holds state.db and runs/<id>/evidence. */
  home: string;
  /** The scratch project's main checkout. */
  projectPath: string;
  outDir: string;
  /** Runs to record; every run of the project when omitted. */
  runIds?: readonly number[];
  homeDir?: string;
}

export interface ExportSummary {
  runs: { id: number; taskId: string; state: string; costUsd: number; models: string[] }[];
  evidenceFiles: number;
}

/** Copies the project's runs (rows and evidence files) into outDir with paths replaced by placeholders. */
export function exportFixture(options: ExportOptions): ExportSummary {
  assertScratchHome(options.home, options.homeDir);
  const root = path.dirname(options.home);
  const replacements = pathReplacements([
    [options.home, PLACEHOLDER_HOME],
    [options.projectPath, PLACEHOLDER_PROJECT],
    [root, PLACEHOLDER_SCRATCH_ROOT],
  ]);
  const db = openDatabaseReadOnly(path.join(options.home, STATE_DB_NAME));
  try {
    const project = db.prepare("SELECT id, slug FROM projects WHERE main_path = ?").get(options.projectPath) as
      | { id: number; slug: string }
      | undefined;
    if (!project) throw new FixtureError(`no project ${options.projectPath} in ${options.home}`);
    const all = (sql: string, ...params: SQLInputValue[]): Row[] => db.prepare(sql).all(...params) as Row[];
    const wanted = options.runIds ? new Set(options.runIds) : undefined;
    const runs = all("SELECT * FROM runs WHERE project_id = ? ORDER BY id", project.id).filter((r) => !wanted || wanted.has(r.id as number));
    const runIds = runs.map((r) => r.id as number);
    const inRuns = `(${runIds.join(",") || "NULL"})`;
    const tables: Record<string, Row[]> = { runs };
    for (const table of RUN_TABLES.slice(1)) tables[table] = all(`SELECT * FROM ${table} WHERE run_id IN ${inRuns} ORDER BY id`);
    const taskIds = new Set(runs.map((r) => r.task_id as string));
    tables[HOLDS_TABLE] = all(`SELECT * FROM ${HOLDS_TABLE} WHERE project_id = ?`, project.id).filter((h) => taskIds.has(h.task_id as string));
    tables[EVENTS_TABLE] = all(`SELECT * FROM ${EVENTS_TABLE} WHERE project_id = ? ORDER BY id`, project.id).filter(
      (e) => e.task_id === null || taskIds.has(e.task_id as string),
    );
    const scrubbed = Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.map((r) => mapStrings(r, replacements))]));
    const timestamps = Object.values(scrubbed).flatMap((rows) =>
      rows.flatMap((r) => TIMESTAMP_COLUMNS.map((c) => r[c]).filter((v): v is number => typeof v === "number")),
    );
    const rows: FixtureRows = {
      formatVersion: FIXTURE_FORMAT_VERSION,
      slug: project.slug,
      referenceTime: Math.max(0, ...timestamps),
      tables: scrubbed,
    };
    const rowsText = `${JSON.stringify(rows, null, 2)}\n`;
    const leaked = leaks(rowsText);
    if (leaked) throw new FixtureError(`the exported rows still contain a machine path (${leaked}); not writing the fixture`);
    mkdirSync(options.outDir, { recursive: true });
    let evidenceFiles = 0;
    for (const id of runIds) {
      const source = path.join(options.home, RUNS_DIR, String(id), EVIDENCE_DIR);
      if (!existsSync(source)) continue;
      for (const file of listFiles(source)) {
        const target = path.join(options.outDir, FIXTURE_EVIDENCE_DIR, String(id), file);
        mkdirSync(path.dirname(target), { recursive: true });
        if (TEXT_EXTENSIONS.has(path.extname(file).toLowerCase())) {
          const text = substitute(readFileSync(path.join(source, file), "utf8"), replacements);
          const found = leaks(text);
          if (found) throw new FixtureError(`evidence file ${file} of run ${id} contains a machine path (${found})`);
          writeFileSync(target, text);
        } else {
          cpSync(path.join(source, file), target);
        }
        evidenceFiles += 1;
      }
    }
    writeFileSync(path.join(options.outDir, FIXTURE_ROWS_FILENAME), rowsText);
    return {
      runs: runs.map((r) => {
        const steps = scrubbed.steps!.filter((s) => s.run_id === r.id);
        return {
          id: r.id as number,
          taskId: r.task_id as string,
          state: r.state as string,
          costUsd: steps.reduce((sum, s) => sum + ((s.cost_usd as number | null) ?? 0), 0),
          models: [...new Set(steps.map((s) => s.model).filter((m): m is string => typeof m === "string"))],
        };
      }),
      evidenceFiles,
    };
  } finally {
    db.close();
  }
}

export interface LoadOptions {
  /** The scratch factory home. Its daemon must not be running. */
  home: string;
  projectPath: string;
  fixtureDir: string;
  homeDir?: string;
}

export interface LoadSummary {
  runs: number;
  rows: number;
  evidenceFiles: number;
  referenceTime: number;
}

function insertRow(store: Store, table: string, row: Row): void {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
  store.db.prepare(sql).run(...columns.map((c) => row[c] as SQLInputValue));
}

/**
 * Inserts the fixture's rows into the scratch home's store and copies its evidence files. The store must already know
 * the project (a daemon has started on it once) and hold no runs, so the recorded ids can be kept and the evidence
 * folders runs/<id>/evidence line up. Events are inserted as processed, so the engine does not act on them.
 */
export function loadFixture(options: LoadOptions): LoadSummary {
  assertScratchHome(options.home, options.homeDir);
  const rowsFile = path.join(options.fixtureDir, FIXTURE_ROWS_FILENAME);
  if (!existsSync(rowsFile)) throw new FixtureError(`${rowsFile} does not exist`);
  const fixture = JSON.parse(readFileSync(rowsFile, "utf8")) as FixtureRows;
  if (fixture.formatVersion !== FIXTURE_FORMAT_VERSION) {
    throw new FixtureError(`fixture format ${fixture.formatVersion} is not ${FIXTURE_FORMAT_VERSION}`);
  }
  const dbPath = path.join(options.home, STATE_DB_NAME);
  if (!existsSync(dbPath)) throw new FixtureError(`${dbPath} does not exist; start the scratch factoryd once so it creates the store`);
  const replacements: Replacement[] = [
    [PLACEHOLDER_HOME, options.home],
    [PLACEHOLDER_PROJECT, options.projectPath],
    [PLACEHOLDER_SCRATCH_ROOT, path.dirname(options.home)],
  ];
  const store = Store.open(dbPath);
  try {
    const project = store.getProjectByPath(options.projectPath);
    if (!project) throw new FixtureError(`the store of ${options.home} does not know project ${options.projectPath}`);
    if (store.listRuns().length > 0) throw new FixtureError(`the store of ${options.home} already has runs; load into a fresh scratch home`);
    let rows = 0;
    store.transaction(() => {
      for (const table of [...RUN_TABLES, HOLDS_TABLE, EVENTS_TABLE]) {
        for (const recorded of fixture.tables[table] ?? []) {
          const row = mapStrings(recorded, replacements);
          if (PROJECT_COLUMN in row) row[PROJECT_COLUMN] = project.id;
          if (table === EVENTS_TABLE) {
            delete row.id;
            row.processed = 1;
          }
          insertRow(store, table, row);
          rows += 1;
        }
      }
    });
    let evidenceFiles = 0;
    const evidenceRoot = path.join(options.fixtureDir, FIXTURE_EVIDENCE_DIR);
    if (existsSync(evidenceRoot)) {
      for (const idDir of readdirSync(evidenceRoot).filter((d) => statSync(path.join(evidenceRoot, d)).isDirectory())) {
        const target = path.join(options.home, RUNS_DIR, idDir, EVIDENCE_DIR);
        for (const file of listFiles(path.join(evidenceRoot, idDir))) {
          mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
          const source = path.join(evidenceRoot, idDir, file);
          if (TEXT_EXTENSIONS.has(path.extname(file).toLowerCase())) {
            writeFileSync(path.join(target, file), substitute(readFileSync(source, "utf8"), replacements));
          } else {
            cpSync(source, path.join(target, file));
          }
          evidenceFiles += 1;
        }
      }
    }
    return { runs: fixture.tables.runs?.length ?? 0, rows, evidenceFiles, referenceTime: fixture.referenceTime };
  } finally {
    store.close();
  }
}
