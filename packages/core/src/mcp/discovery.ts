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

/** The server definitions found, by name, as the Agent SDK takes them. */
export type DiscoveredMcpServers = Record<string, McpServerConfig>;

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

/** Converts one definition from a Claude Code file to the SDK shape; undefined when it has no usable command or url. */
export function toMcpServerConfig(definition: unknown): McpServerConfig | undefined {
  if (!isRecord(definition)) return undefined;
  const type = definition["type"];
  if (type === TRANSPORT.sse || type === TRANSPORT.http) {
    const url = definition["url"];
    if (typeof url !== "string" || url === "") return undefined;
    const headers = stringRecord(definition["headers"]);
    return { type, url, ...(headers ? { headers } : {}) };
  }
  if (type !== undefined && type !== TRANSPORT.stdio) return undefined;
  const command = definition["command"];
  if (typeof command !== "string" || command === "") return undefined;
  const args = stringArray(definition["args"]);
  const env = stringRecord(definition["env"]);
  return { type: TRANSPORT.stdio, command, ...(args ? { args } : {}), ...(env ? { env } : {}) };
}

function serversOf(container: unknown): DiscoveredMcpServers {
  const out: DiscoveredMcpServers = {};
  const servers = isRecord(container) ? container[MCP_SERVERS_KEY] : undefined;
  if (!isRecord(servers)) return out;
  for (const [name, definition] of Object.entries(servers)) {
    const config = toMcpServerConfig(definition);
    if (config) out[name] = config;
  }
  return out;
}

/**
 * Finds MCP server definitions by name: the user's `~/.claude.json` (top-level `mcpServers`, then the
 * entry for the project's main checkout) first, then the project's `.mcp.json`, which wins on a name
 * clash. Both files are only read. A definition without a usable command or url is ignored. Throws
 * McpDiscoveryError when a file exists but cannot be read as JSON.
 */
export async function discoverMcpServers(options: DiscoverMcpOptions): Promise<DiscoveredMcpServers> {
  const homeDir = options.homeDir ?? os.homedir();
  const user = await readJsonIfPresent(path.join(homeDir, USER_CLAUDE_FILE));
  const projects = isRecord(user) ? user[USER_PROJECTS_KEY] : undefined;
  const checkoutKeys = new Set([options.projectPath, path.resolve(options.projectPath)]);
  try {
    checkoutKeys.add(await realpath(options.projectPath));
  } catch {
    // The checkout is gone; the other keys still apply.
  }
  const userProject: DiscoveredMcpServers = {};
  if (isRecord(projects)) {
    for (const key of checkoutKeys) Object.assign(userProject, serversOf(projects[key]));
  }
  const project = serversOf(await readJsonIfPresent(path.join(options.projectPath, PROJECT_MCP_FILE)));
  return { ...serversOf(user), ...userProject, ...project };
}

export interface SelectedMcpServers {
  /** The discovered servers the policy allows. */
  servers: Record<string, McpServerConfig>;
  /** Allowed names that no file defines. */
  missing: string[];
}

/**
 * Applies a step's MCP policy to the discovered servers: `allow` names servers (`"*"` is every discovered
 * one), `deny` removes names. With no policy or an empty allow list the step gets none.
 */
export function selectMcpServers(discovered: DiscoveredMcpServers, policy: McpPolicy | undefined): SelectedMcpServers {
  const allow = policy?.allow ?? [];
  const deny = new Set(policy?.deny ?? []);
  const wanted = new Set<string>();
  for (const name of allow) {
    if (name === MCP_ALLOW_ALL) for (const found of Object.keys(discovered)) wanted.add(found);
    else wanted.add(name);
  }
  const servers: Record<string, McpServerConfig> = {};
  const missing: string[] = [];
  for (const name of wanted) {
    if (deny.has(name)) continue;
    const config = discovered[name];
    if (config) servers[name] = config;
    else missing.push(name);
  }
  return { servers, missing };
}

/** Why a step is blocked when an allowed server was not found. */
export const missingMcpServersReason = (step: string, missing: readonly string[]): string =>
  `MCP ${missing.length === 1 ? "server" : "servers"} ${missing.map((n) => `"${n}"`).join(", ")} allowed for the ${step} step ${missing.length === 1 ? "was" : "were"} not found in ${PROJECT_MCP_FILE} or ~/${USER_CLAUDE_FILE}`;
