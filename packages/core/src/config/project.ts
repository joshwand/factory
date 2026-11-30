import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { type ConfigError, type Result, zodIssuesToErrors } from "./errors.js";
import { type ProjectConfig, STATUS_ROLES, projectConfigSchema } from "./schema.js";

export const FACTORY_YML = "factory.yml";
export const BACKLOG_CONFIG_CANDIDATES = ["backlog.config.yml", "backlog/config.yml", ".backlog/config.yml"] as const;
export const BACKLOG_DIRECTORY_KEY = "backlog_directory";
export const BACKLOG_CONFIG_IN_DIR = "config.yml";

export interface LoadedProject {
  enabled: true;
  path: string;
  config: ProjectConfig;
  statuses: string[];
  backlogConfigPath: string;
  /** The backlog folder relative to the project root (honours backlog_directory). */
  backlogDir: string;
  /** True when Backlog.md's `auto_commit` setting is on. */
  autoCommit: boolean;
}

export interface DisabledProject {
  enabled: false;
  path: string;
  errors: ConfigError[];
}

export type ProjectLoadResult = LoadedProject | DisabledProject;

interface BacklogConfig {
  file: string;
  statuses: string[];
  backlogDir: string;
  autoCommit: boolean;
}

export const BACKLOG_AUTO_COMMIT_KEY = "auto_commit";

/** Backlog.md's folder when the config does not name one. */
export const DEFAULT_BACKLOG_DIR = "backlog";

/** The backlog folder implied by where the config file was found when backlog_directory is unset. */
function implicitBacklogDir(projectPath: string, file: string): string {
  const parent = path.relative(projectPath, path.dirname(file));
  return parent === "" ? DEFAULT_BACKLOG_DIR : parent;
}

function normalizeDir(dir: string): string {
  const normalized = path.normalize(dir).replace(/[\\/]+$/, "");
  return normalized === "" ? "." : normalized;
}

async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/** Undefined when the file does not exist. */
async function readYaml(file: string): Promise<Result<unknown> | undefined> {
  const text = await readText(file);
  if (text === undefined) return undefined;
  try {
    return { ok: true, value: parse(text) ?? {} };
  } catch (err) {
    return { ok: false, errors: [{ code: "invalid-yaml", file, message: (err as Error).message }] };
  }
}

function statusesOf(file: string, doc: unknown, backlogDir: string): Result<BacklogConfig> {
  const statuses = (doc as Record<string, unknown> | null)?.statuses;
  if (!Array.isArray(statuses) || statuses.length === 0 || !statuses.every((s) => typeof s === "string")) {
    return {
      ok: false,
      errors: [
        { code: "backlog-statuses-missing", file, field: "statuses", message: "Backlog config has no statuses list" },
      ],
    };
  }
  return { ok: true, value: {
      file,
      statuses: statuses as string[],
      backlogDir,
      autoCommit: (doc as Record<string, unknown>)[BACKLOG_AUTO_COMMIT_KEY] === true,
    },
  };
}

/** Finds and parses the project's Backlog.md config, honouring backlog_directory. */
export async function readBacklogConfig(projectPath: string): Promise<Result<BacklogConfig>> {
  const candidates = BACKLOG_CONFIG_CANDIDATES.map((c) => path.join(projectPath, c));
  for (const file of candidates) {
    const yaml = await readYaml(file);
    if (!yaml) continue;
    if (!yaml.ok) return yaml;
    const dir = (yaml.value as Record<string, unknown>)[BACKLOG_DIRECTORY_KEY];
    if (typeof dir === "string" && dir !== "") {
      const viaDir = path.join(projectPath, dir, BACKLOG_CONFIG_IN_DIR);
      if (!candidates.includes(viaDir)) {
        const nested = await readYaml(viaDir);
        if (nested) return nested.ok ? statusesOf(viaDir, nested.value, normalizeDir(dir)) : nested;
      }
    }
    const configured = typeof dir === "string" && dir !== "" ? normalizeDir(dir) : implicitBacklogDir(projectPath, file);
    return statusesOf(file, yaml.value, configured);
  }
  return {
    ok: false,
    errors: [
      {
        code: "backlog-config-missing",
        file: projectPath,
        message: `No Backlog.md config found (tried ${BACKLOG_CONFIG_CANDIDATES.join(", ")})`,
      },
    ],
  };
}

/** Reads and validates factory.yml at the project root. */
export async function readProjectConfig(projectPath: string): Promise<Result<ProjectConfig>> {
  const file = path.join(projectPath, FACTORY_YML);
  const yaml = await readYaml(file);
  if (!yaml) return { ok: false, errors: [{ code: "file-missing", file, message: `${FACTORY_YML} not found` }] };
  if (!yaml.ok) return yaml;
  const parsed = projectConfigSchema.safeParse(yaml.value);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrors(file, parsed.error) };
  return { ok: true, value: parsed.data };
}

/** Loads one project; any problem returns it as disabled with every error found. */
export async function loadProject(projectPath: string): Promise<ProjectLoadResult> {
  const root = path.resolve(projectPath);
  const errors: ConfigError[] = [];
  const factory = await readProjectConfig(root);
  if (!factory.ok) errors.push(...factory.errors);
  const backlog = await readBacklogConfig(root);
  if (!backlog.ok) errors.push(...backlog.errors);

  if (!factory.ok || !backlog.ok) return { enabled: false, path: root, errors };

  for (const role of STATUS_ROLES) {
    const name = factory.value.statusMap[role];
    if (!backlog.value.statuses.includes(name)) {
      errors.push({
        code: "status-not-in-backlog",
        file: path.join(root, FACTORY_YML),
        field: `statusMap.${role}`,
        message: `"${name}" is not in Backlog statuses (${backlog.value.statuses.join(", ")}) from ${backlog.value.file}`,
      });
    }
  }
  if (errors.length > 0) return { enabled: false, path: root, errors };
  return {
    enabled: true,
    path: root,
    config: factory.value,
    statuses: backlog.value.statuses,
    backlogConfigPath: backlog.value.file,
    backlogDir: backlog.value.backlogDir,
    autoCommit: backlog.value.autoCommit,
  };
}

/** Loads every project path; one invalid project never prevents the others loading. */
export async function loadProjects(projectPaths: string[]): Promise<ProjectLoadResult[]> {
  return Promise.all(projectPaths.map((p) => loadProject(p)));
}
