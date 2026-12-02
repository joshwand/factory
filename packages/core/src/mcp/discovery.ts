import { readFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MCP_ALLOW_ALL, type McpPolicy } from "../config/schema.js";
import type { McpServerConfig } from "../runner/types.js";

/** File in a project's main checkout that lists its MCP servers. */
export const PROJECT_MCP_FILE = ".mcp.json";
/** Claude Code's own settings file in the user's home folder; factory only reads it. */
export const USER_CLAUDE_FILE = ".claude.json";
/** Key that holds server definitions by name in both files. */
export const MCP_SERVERS_KEY = "mcpServers";
/** Key in the user file that holds the per-project entries, keyed by checkout path. */
export const USER_PROJECTS_KEY = "projects";

const TRANSPORT = { stdio: "stdio", sse: "sse", http: "http" } as const;

/** Thrown when a file that exists cannot be read as JSON; the message names the file. */
export class McpDiscoveryError extends Error {}

export interface DiscoverMcpOptions {
  /** The project's main checkout. */
  projectPath: string;
  /** Home folder holding `.claude.json`; defaults to the home of the running process. */
  homeDir?: string;
}

/** The definitions found, by name, as the Agent SDK takes them. */
export type DiscoveredMcpServers = Record<string, McpServerConfig>;

/** What discovery found: usable definitions, and names whose winning definition could not be used, with why. */
export interface McpDiscovery {
  servers: DiscoveredMcpServers;
  invalid: Record<string, string>;
}

async function readJsonIfPresent(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new McpDiscoveryError(`could not read ${file}: ${(err as Error).message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new McpDiscoveryError(`${file} is not valid JSON: ${(err as Error).message}`);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringRecord = (value: unknown): Record<string, string> | undefined => {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).filter((e): e is [string, string] => typeof e[1] === "string");
  return Object.fromEntries(entries);
};

const stringArray = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((v) => typeof v === "string") ? (value as string[]) : undefined;

export type ParsedMcpDefinition = { ok: true; config: McpServerConfig } | { ok: false; reason: string };

/** Converts one definition from a Claude Code file to the SDK shape, or says why it cannot be used. */
export function parseMcpServerDefinition(definition: unknown): ParsedMcpDefinition {
  if (!isRecord(definition)) return { ok: false, reason: "the definition is not an object" };
  const type = definition["type"];
  if (type === TRANSPORT.sse || type === TRANSPORT.http) {
    const url = definition["url"];
    if (typeof url !== "string" || url === "") return { ok: false, reason: `a ${type} server needs a url` };
    const headers = stringRecord(definition["headers"]);
    return { ok: true, config: { type, url, ...(headers ? { headers } : {}) } };
  }
  if (type !== undefined && type !== TRANSPORT.stdio) return { ok: false, reason: `unsupported server type "${String(type)}"` };
  const command = definition["command"];
  if (typeof command !== "string" || command === "") return { ok: false, reason: "a stdio server needs a command" };
  const args = stringArray(definition["args"]);
  const env = stringRecord(definition["env"]);
  return { ok: true, config: { type: TRANSPORT.stdio, command, ...(args ? { args } : {}), ...(env ? { env } : {}) } };
}

/** Converts one definition to the SDK shape; undefined when it cannot be used. */
export function toMcpServerConfig(definition: unknown): McpServerConfig | undefined {
  const parsed = parseMcpServerDefinition(definition);
  return parsed.ok ? parsed.config : undefined;
}

/** Layers the definitions of one source over what lower-precedence sources found: a name defined here replaces the earlier one, valid or not. */
function layer(into: McpDiscovery, container: unknown): void {
  const servers = isRecord(container) ? container[MCP_SERVERS_KEY] : undefined;
  if (!isRecord(servers)) return;
  for (const [name, definition] of Object.entries(servers)) {
    const parsed = parseMcpServerDefinition(definition);
    delete into.servers[name];
    delete into.invalid[name];
    if (parsed.ok) into.servers[name] = parsed.config;
    else into.invalid[name] = parsed.reason;
  }
}

/**
 * Finds MCP server definitions by name. Precedence on a name clash, highest first: the project's
 * `.mcp.json`, the user's `~/.claude.json` entry for the project's main checkout, the user's top-level
 * `mcpServers`. (Claude Code itself orders these differently.) Both files are only read. A definition
 * without a usable command or url is reported in `invalid` with the reason, and shadows lower sources. Throws
 * McpDiscoveryError when a file exists but cannot be read as JSON.
 */
export async function discoverMcpServers(options: DiscoverMcpOptions): Promise<McpDiscovery> {
  const homeDir = options.homeDir ?? os.homedir();
  const user = await readJsonIfPresent(path.join(homeDir, USER_CLAUDE_FILE));
  const projects = isRecord(user) ? user[USER_PROJECTS_KEY] : undefined;
  const checkoutKeys = new Set([options.projectPath, path.resolve(options.projectPath)]);
  try {
    checkoutKeys.add(await realpath(options.projectPath));
  } catch {
    // The checkout is gone; the other keys still apply.
  }
  const found: McpDiscovery = { servers: {}, invalid: {} };
  layer(found, user);
  if (isRecord(projects)) {
    for (const key of checkoutKeys) layer(found, projects[key]);
  }
  layer(found, await readJsonIfPresent(path.join(options.projectPath, PROJECT_MCP_FILE)));
  return found;
}

export interface SelectedMcpServers {
  /** The discovered servers the policy allows. */
  servers: Record<string, McpServerConfig>;
  /** Allowed names that no file defines. */
  missing: string[];
  /** Allowed names that a file defines but whose definition is unusable, with the reason. */
  invalid: Record<string, string>;
}

/**
 * Applies a step's MCP policy to the discovered servers: `allow` names servers (`"*"` is every
 * discovered usable one), `deny` removes names. With no policy or an empty allow list the step gets none.
 */
export function selectMcpServers(discovered: McpDiscovery, policy: McpPolicy | undefined): SelectedMcpServers {
  const allow = policy?.allow ?? [];
  const deny = new Set(policy?.deny ?? []);
  const wanted = new Set<string>();
  for (const name of allow) {
    if (name === MCP_ALLOW_ALL) for (const found of Object.keys(discovered.servers)) wanted.add(found);
    else wanted.add(name);
  }
  const servers: Record<string, McpServerConfig> = {};
  const missing: string[] = [];
  const invalid: Record<string, string> = {};
  for (const name of wanted) {
    if (deny.has(name)) continue;
    const config = discovered.servers[name];
    const reason = discovered.invalid[name];
    if (config) servers[name] = config;
    else if (reason !== undefined) invalid[name] = reason;
    else missing.push(name);
  }
  return { servers, missing, invalid };
}

/** Why a step is blocked when an allowed server was not found or cannot be used. */
export const unusableMcpServersReason = (step: string, selected: Pick<SelectedMcpServers, "missing" | "invalid">): string => {
  const parts = [
    ...selected.missing.map((n) => `MCP server "${n}" allowed for the ${step} step was not found in ${PROJECT_MCP_FILE} or ~/${USER_CLAUDE_FILE}`),
    ...Object.entries(selected.invalid).map(
      ([n, why]) => `MCP server "${n}" allowed for the ${step} step is defined but invalid (${why})`,
    ),
  ];
  return parts.join("; ");
};
