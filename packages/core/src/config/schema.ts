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

export const verifyStepSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("commands"),
    commands: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    kind: z.literal("agent-checklist"),
    start: z.string().min(1),
    url: z.string().min(1),
    checklistFrom: z.string().min(1).default("acceptance-criteria"),
  }),
  z.object({
    kind: z.literal("external"),
    command: z.string().min(1),
  }),
]);
export type VerifyStep = z.infer<typeof verifyStepSchema>;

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
  verify: z.array(verifyStepSchema).default([]),
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

const PORT_PLACEHOLDER = /\{port\}/g;

/** Replaces every `{port}` placeholder in a verifier start command or URL. */
export function substitutePort(template: string, port: number): string {
  return template.replace(PORT_PLACEHOLDER, String(port));
}
