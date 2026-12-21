import { z } from "zod";

export const STATUS_ROLES = ["ready", "active", "review", "done"] as const;
export const MODEL_ROLES = ["implement", "review"] as const;

export const DEFAULT_WEB_PORT = 4747;
/** Runs in flight across all projects. */
export const DEFAULT_CONCURRENCY_LIMIT = 3;
/** Whether factoryd restarts itself onto a newer build on disk once no step is running. */
export const DEFAULT_RESTART_ON_NEW_BUILD = true;
/** Runs in flight in one project. */
export const DEFAULT_PROJECT_CONCURRENCY_LIMIT = 1;
export const DEFAULT_BASE_BRANCH = "main";
export const DEFAULT_TRIGGER_ASSIGNEE = "@factory";

export const statusRoleSchema = z.enum(STATUS_ROLES);
export type StatusRole = z.infer<typeof statusRoleSchema>;

/** Shown when the reviewer and implementer models are the same. */
export const REVIEW_MODEL_MATCHES_IMPLEMENT_MESSAGE =
  "models.review must differ from models.implement: the review is an adversarial read by a different model";

/** Whether two model names are the same once case and surrounding spaces are ignored. */
export function sameModelName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export const modelsSchema = z
  .object({
    implement: z.string().min(1).default("sonnet"),
    review: z.string().min(1).default("opus"),
    /** The verify step's model; the implement model when unset. */
    verify: z.string().min(1).optional(),
    /** The plan step's model; the implement model when unset. */
    plan: z.string().min(1).optional(),
  })
  .refine((models) => !sameModelName(models.implement, models.review), {
    message: REVIEW_MODEL_MATCHES_IMPLEMENT_MESSAGE,
    path: ["review"],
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
  restartOnNewBuild: z.boolean().default(DEFAULT_RESTART_ON_NEW_BUILD),
  models: modelsSchema.prefault({}),
  budgets: budgetsSchema.prefault({}),
});
export type GlobalConfig = z.infer<typeof globalConfigSchema>;

/** Shown when `verify` is the old list of verifier steps. */
export const OLD_VERIFY_LIST_MESSAGE =
  "verify must be a mapping with optional `tests` (a command) and `app` ({ start, url, instructions }); the old list of verify steps is no longer supported";

/** Shown when `verify.app` still carries the `mcp` key from the first design. */
export const OLD_VERIFY_APP_MCP_MESSAGE = "verify.app.mcp is no longer supported; list MCP servers under steps.verify.mcp.allow instead";
/** Shown when `verify.app.url` has a `{port}` placeholder but nothing starts the app on that port. */
export const URL_PORT_NEEDS_START_MESSAGE = "verify.app.url contains {port}, which factory fills in only when verify.app.start is set";
const PORT_PLACEHOLDER_TEXT = "{port}";

const verifyAppSchema = z
  .unknown()
  .refine((value) => !(typeof value === "object" && value !== null && "mcp" in value), { message: OLD_VERIFY_APP_MCP_MESSAGE, abort: true })
  .pipe(
    z
      .strictObject({
        start: z.string().min(1).optional(),
        url: z.string().min(1),
        instructions: z.string().min(1).optional(),
      })
      .refine((app) => app.start !== undefined || !app.url.includes(PORT_PLACEHOLDER_TEXT), {
        message: URL_PORT_NEEDS_START_MESSAGE,
        path: ["url"],
      }),
  );

/** Default for `verify.liveCheckUsd`. */
export const DEFAULT_LIVE_CHECK_USD = 2;

const verifyObjectSchema = z.strictObject({
  /** Command the verify agent reruns as a backstop; its exit code and transcript go in the verify report. */
  tests: z.string().min(1).optional(),
  /** How to run the app for the verify agent. `start` is optional when the app is already reachable at `url`. */
  app: verifyAppSchema.optional(),
  /**
   * Dollars the operator approves in advance, per run, for live checks that spend money outside the step's own
   * session (for example agent runs inside a scratch copy of the app). The plan and verify prompts state it.
   */
  liveCheckUsd: z.number().positive().default(DEFAULT_LIVE_CHECK_USD),
});

export const verifySchema = z
  .unknown()
  .refine((value) => !Array.isArray(value), { message: OLD_VERIFY_LIST_MESSAGE, abort: true })
  .pipe(verifyObjectSchema)
  .prefault({});
export type VerifyConfig = z.infer<typeof verifySchema>;

/** Which MCP servers, discovered by name, a step may use. With no setting a step gets none besides factory's own. */
export const mcpPolicySchema = z.strictObject({
  allow: z.array(z.string().min(1)).default([]),
  deny: z.array(z.string().min(1)).default([]),
});
export type McpPolicy = z.infer<typeof mcpPolicySchema>;

/** Name in `allow` that stands for every discovered server. */
export const MCP_ALLOW_ALL = "*";

export const STEP_SETTING_ROLES = ["implement", "verify"] as const;
const stepSettingsSchema = z.strictObject({ mcp: mcpPolicySchema.optional() });
export type StepSettings = z.infer<typeof stepSettingsSchema>;
export const stepsSchema = z.strictObject({
  implement: stepSettingsSchema.optional(),
  verify: stepSettingsSchema.optional(),
});
export type StepsConfig = z.infer<typeof stepsSchema>;

export const DEFAULT_FEATURE_BRANCH_OPT_OUT_LABEL = "no-feature-branch";
const featureBranchSchema = z.strictObject({
  optOutLabel: z.string().min(1).default(DEFAULT_FEATURE_BRANCH_OPT_OUT_LABEL),
});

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
  featureBranch: featureBranchSchema.prefault({}),
  concurrencyLimit: z.number().int().positive().default(DEFAULT_PROJECT_CONCURRENCY_LIMIT),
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
