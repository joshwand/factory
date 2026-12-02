import { existsSync } from "node:fs";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import { RESUMABLE_RUN_STATES, STEP_STATE } from "../engine/constants.js";
import { schemaVersion } from "./db.js";
import { MIGRATIONS } from "./migrations.js";
import { DatabaseSync } from "./sqlite.js";

const READ_ONLY_BUSY_TIMEOUT_MS = 5000;
/** The first schema version with the runs and steps tables the read-only queries use. */
const MIN_READABLE_SCHEMA_VERSION = 1;

/** The database is missing, cannot be opened, or has a schema this build does not understand. */
export class ReadOnlyDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReadOnlyDatabaseError";
  }
}

/**
 * Opens an existing database read-only: it never creates the file and never migrates.
 * Throws ReadOnlyDatabaseError when the file is missing or unreadable, or when its schema
 * version is outside what this build knows (older than the first migration, or newer).
 */
export function openDatabaseReadOnly(path: string): DatabaseSyncType {
  if (!existsSync(path)) throw new ReadOnlyDatabaseError(`${path} does not exist`);
  let db: DatabaseSyncType;
  let version: number;
  try {
    db = new DatabaseSync(path, { readOnly: true });
  } catch (err) {
    throw new ReadOnlyDatabaseError(`could not open ${path}: ${(err as Error).message}`);
  }
  try {
    db.exec(`PRAGMA busy_timeout = ${READ_ONLY_BUSY_TIMEOUT_MS}`);
    version = schemaVersion(db);
  } catch (err) {
    db.close();
    throw new ReadOnlyDatabaseError(`could not read ${path}: ${(err as Error).message}`);
  }
  if (version < MIN_READABLE_SCHEMA_VERSION || version > MIGRATIONS.length) {
    db.close();
    throw new ReadOnlyDatabaseError(
      `${path} has schema version ${version}; this build understands ${MIN_READABLE_SCHEMA_VERSION} to ${MIGRATIONS.length}`,
    );
  }
  return db;
}

/** A run with work in flight: a running step, or a mid-flight run state between steps. */
export interface ActiveWork {
  runId: number;
  taskId: string;
  /** The running step's role, or `run state <state>` for a mid-flight run with no running step. */
  activity: string;
}

/**
 * Lists work in flight on a database opened with openDatabaseReadOnly: every running step,
 * then every run in a resumable (mid-flight) state that has no running step. Read-only queries.
 */
export function listActiveWork(db: DatabaseSyncType): ActiveWork[] {
  const steps = db
    .prepare(
      "SELECT s.run_id AS run_id, r.task_id AS task_id, s.role AS role FROM steps s JOIN runs r ON r.id = s.run_id WHERE s.state = ? ORDER BY s.id",
    )
    .all(STEP_STATE.running) as { run_id: number; task_id: string; role: string }[];
  const placeholders = RESUMABLE_RUN_STATES.map(() => "?").join(", ");
  const runs = db
    .prepare(
      `SELECT r.id AS id, r.task_id AS task_id, r.state AS state FROM runs r WHERE r.state IN (${placeholders}) ` +
        "AND NOT EXISTS (SELECT 1 FROM steps s WHERE s.run_id = r.id AND s.state = ?) ORDER BY r.id",
    )
    .all(...RESUMABLE_RUN_STATES, STEP_STATE.running) as { id: number; task_id: string; state: string }[];
  return [
    ...steps.map((s) => ({ runId: s.run_id, taskId: s.task_id, activity: s.role })),
    ...runs.map((r) => ({ runId: r.id, taskId: r.task_id, activity: `run state ${r.state}` })),
  ];
}
