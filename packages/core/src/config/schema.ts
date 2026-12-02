import { z } from "zod";

export const STATUS_ROLES = ["ready", "active", "review", "done"] as const;
export const MODEL_ROLES = ["implement", "review", "fix"] as const;

export const DEFAULT_WEB_PORT = 4747;
// One run at a time until the user decides concurrency limits (design open question 1).
export const DEFAULT_CONCURRENCY_LIMIT = 1;
export const DEFAULT_BASE_BRANCH = "main";
export const DEFAULT_TRIGGER_ASSIGNEE = "@factory";

export const statusRoleSchema = z.enum(STATUS_ROLES);
export type StatusRole = z.infer<typeof statusRoleSchema>;

export const modelsSchema = z.object({
  implement: z.string().min(1).default("sonnet"),
  review: z.string().min(1).default("opus"),
  fix: z.string().min(1).default("sonnet"),
  /** The verify step's model; the implement model when unset. */
  verify: z.string().min(1).optional(),
});
export type Models = z.infer<typeof modelsSchema>;

export const budgetsSchema = z.object({
  perRunUsd: z.number().positive().default(10),
  perStepTurns: z.number().int().positive().default(80),
  perStepMinutes: z.number().positive().default(45),
});
export type Budgets = z.infer<typeof budgetsSchema>;

export const globalConfigSchema = z.object({
  projects: z.array(z.string().min(1)).default([]),
  webPort: z.number().int().min(1).max(65535).default(DEFAULT_WEB_PORT),
  concurrencyLimit: z.number().int().positive().default(DEFAULT_CONCURRENCY_LIMIT),
  models: modelsSchema.prefault({}),
  budgets: budgetsSchema.prefault({}),
});
export type GlobalConfig = z.infer<typeof globalConfigSchema>;

/** Shown when `verify` is the old list of verifier steps. */
export const OLD_VERIFY_LIST_MESSAGE =
  "verify must be a mapping with optional `tests` (a command) and `app` ({ start, url, instructions }); the old list of verify steps is no longer supported";

const verifyObjectSchema = z.object({
  /** Command the verify agent reruns as a backstop; its exit code and transcript go in the verify report. */
  tests: z.string().min(1).optional(),
  /** How to run the app for the verify agent. `start` is optional when the app is already reachable at `url`. */
  app: z
    .object({
      start: z.string().min(1).optional(),
      url: z.string().min(1),
      instructions: z.string().min(1).optional(),
    })
    .optional(),
});

export const verifySchema = z
  .unknown()
  .refine((value) => !Array.isArray(value), { message: OLD_VERIFY_LIST_MESSAGE, abort: true })
  .pipe(verifyObjectSchema)
  .prefault({});
export type VerifyConfig = z.infer<typeof verifySchema>;

/** Which MCP servers, discovered by name, a step may use. With no setting a step gets none besides factory's own. */
export const mcpPolicySchema = z.object({
  allow: z.array(z.string().min(1)).default([]),
  deny: z.array(z.string().min(1)).default([]),
});
export type McpPolicy = z.infer<typeof mcpPolicySchema>;

/** Name in `allow` that stands for every discovered server. */
export const MCP_ALLOW_ALL = "*";

export const STEP_SETTING_ROLES = ["implement", "verify"] as const;
const stepSettingsSchema = z.object({ mcp: mcpPolicySchema.optional() });
export type StepSettings = z.infer<typeof stepSettingsSchema>;
export const stepsSchema = z.object({
  implement: stepSettingsSchema.optional(),
  verify: stepSettingsSchema.optional(),
});
export type StepsConfig = z.infer<typeof stepsSchema>;

export const projectConfigSchema = z.object({
  statusMap: z.object({
    ready: z.string().min(1),
    active: z.string().min(1),
    review: z.string().min(1),
    done: z.string().min(1),
  }),
  trigger: z
    .object({
      assignee: z.string().min(1).default(DEFAULT_TRIGGER_ASSIGNEE),
      status: statusRoleSchema.default("ready"),
    })
    .prefault({}),
  baseBranch: z.string().min(1).default(DEFAULT_BASE_BRANCH),
  models: modelsSchema.optional(),
  budgets: budgetsSchema.partial().optional(),
  review: z.object({ maxFixRounds: z.number().int().min(0).default(2) }).prefault({}),
  worktree: z
    .object({
      copyFiles: z.array(z.string()).default([]),
      setup: z.array(z.string()).default([]),
      envAllow: z.array(z.string()).default([]),
    })
    .prefault({}),
  verify: verifySchema,
  steps: stepsSchema.prefault({}),
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

const PORT_PLACEHOLDER = /\{port\}/g;

/** Replaces every `{port}` placeholder in a verifier start command or URL. */
export function substitutePort(template: string, port: number): string {
  return template.replace(PORT_PLACEHOLDER, String(port));
}
