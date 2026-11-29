import { createRequire } from "node:module";

type SqliteModule = typeof import("node:sqlite");

const SQLITE_WARNING_NAME = "ExperimentalWarning";
const SQLITE_WARNING_TEXT = "SQLite is an experimental feature";

const require = createRequire(import.meta.url);

function warningName(args: unknown[]): string | undefined {
  const second = args[1];
  if (typeof second === "string") return second;
  if (second && typeof second === "object" && "type" in second) return String((second as { type: unknown }).type);
  if (args[0] instanceof Error) return args[0].name;
  return undefined;
}

function warningText(warning: unknown): string {
  return warning instanceof Error ? warning.message : String(warning);
}

/**
 * Runs load while dropping only node:sqlite's own ExperimentalWarning. Node emits that warning
 * synchronously during the first load, so process.emitWarning is wrapped for that call alone
 * and restored afterwards; every other warning, before, during or after, is untouched.
 */
export function withoutSqliteWarning<T>(load: () => T): T {
  const original = process.emitWarning;
  process.emitWarning = ((...args: unknown[]) => {
    if (warningName(args) === SQLITE_WARNING_NAME && warningText(args[0]).includes(SQLITE_WARNING_TEXT)) return;
    return (original as (...a: unknown[]) => void).apply(process, args);
  }) as typeof process.emitWarning;
  try {
    return load();
  } finally {
    process.emitWarning = original;
  }
}

export function loadSqlite(): SqliteModule {
  return withoutSqliteWarning(() => require("node:sqlite") as SqliteModule);
}

export const { DatabaseSync } = loadSqlite();
