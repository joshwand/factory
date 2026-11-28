import type { ZodError } from "zod";

export type ConfigErrorCode =
  | "file-missing"
  | "invalid-yaml"
  | "invalid-schema"
  | "status-not-in-backlog"
  | "backlog-config-missing"
  | "backlog-statuses-missing";

/** A configuration problem, naming the file and (when known) the field. */
export interface ConfigError {
  code: ConfigErrorCode;
  file: string;
  field?: string;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; errors: ConfigError[] };

export function zodIssuesToErrors(file: string, error: ZodError): ConfigError[] {
  return error.issues.map((issue) => ({
    code: "invalid-schema" as const,
    file,
    field: issue.path.map(String).join(".") || undefined,
    message: issue.message,
  }));
}
