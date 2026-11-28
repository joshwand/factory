import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { parse, stringify } from "yaml";
import { type ConfigError, type Result, zodIssuesToErrors } from "./errors.js";
import { type GlobalConfig, globalConfigSchema } from "./schema.js";

export const FACTORY_HOME_ENV = "FACTORY_HOME";
export const DEFAULT_HOME_DIRNAME = ".factory";
export const GLOBAL_CONFIG_FILENAME = "config.yml";

export interface HomeOptions {
  env?: Record<string, string | undefined>;
  homeDir?: string;
}

/** FACTORY_HOME if set, else ~/.factory. Both inputs are injectable for tests. */
export function resolveFactoryHome(options: HomeOptions = {}): string {
  const env = options.env ?? process.env;
  const fromEnv = env[FACTORY_HOME_ENV];
  if (fromEnv && fromEnv.trim() !== "") return path.resolve(fromEnv);
  return path.join(options.homeDir ?? homedir(), DEFAULT_HOME_DIRNAME);
}

/** Creates the home directory and a default config.yml when absent. Never overwrites. */
export async function ensureFactoryHome(
  home: string,
): Promise<{ home: string; configPath: string; created: boolean }> {
  await mkdir(home, { recursive: true });
  const configPath = path.join(home, GLOBAL_CONFIG_FILENAME);
  const defaults = globalConfigSchema.parse({});
  try {
    await writeFile(configPath, stringify(defaults), { flag: "wx" });
    return { home, configPath, created: true };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return { home, configPath, created: false };
    throw err;
  }
}

/** Reads and validates the global config, creating the home on first use. */
export async function loadGlobalConfig(home: string): Promise<Result<GlobalConfig>> {
  const { configPath } = await ensureFactoryHome(home);
  let raw: unknown;
  try {
    raw = parse(await readFile(configPath, "utf8")) ?? {};
  } catch (err) {
    const e: ConfigError = { code: "invalid-yaml", file: configPath, message: (err as Error).message };
    return { ok: false, errors: [e] };
  }
  const parsed = globalConfigSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrors(configPath, parsed.error) };
  return { ok: true, value: parsed.data };
}
