import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export const LOG_DIRNAME = "logs";
export const LOG_FILENAME = "factoryd.log";

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface LoggerOptions {
  /** Log file path; omitted means no file output. */
  file?: string;
  /** Also write each line to stdout. */
  stdout?: boolean;
  level?: LogLevel;
  now?: () => Date;
}

export function logFilePath(home: string): string {
  return path.join(home, LOG_DIRNAME, LOG_FILENAME);
}

/** Line logger: `<iso time> <LEVEL> message {json fields}` to a file and optionally stdout. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const min = LEVEL_RANK[options.level ?? "info"];
  const now = options.now ?? (() => new Date());
  if (options.file) mkdirSync(path.dirname(options.file), { recursive: true });
  const write = (level: LogLevel, message: string, fields?: Record<string, unknown>): void => {
    if (LEVEL_RANK[level] < min) return;
    const suffix = fields && Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : "";
    const line = `${now().toISOString()} ${level.toUpperCase()} ${message}${suffix}\n`;
    if (options.file) appendFileSync(options.file, line);
    if (options.stdout) process.stdout.write(line);
  };
  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
  };
}

export const silentLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
