import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  discoverMcpServers,
  McpDiscoveryError,
  unusableMcpServersReason,
  selectMcpServers,
  toMcpServerConfig,
} from "./discovery.js";

let tmp: string;
let projectPath: string;
let homeDir: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "factory-mcp-"));
  projectPath = path.join(tmp, "project");
  homeDir = path.join(tmp, "home");
  await mkdir(projectPath, { recursive: true });
  await mkdir(homeDir, { recursive: true });
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const writeProjectMcp = (servers: unknown) => writeFile(path.join(projectPath, ".mcp.json"), JSON.stringify({ mcpServers: servers }));
const writeUserFile = (doc: unknown) => writeFile(path.join(homeDir, ".claude.json"), JSON.stringify(doc));

describe("toMcpServerConfig", () => {
  it("converts stdio, sse and http definitions and drops unusable ones", () => {
    expect(toMcpServerConfig({ command: "npx", args: ["-y", "x"], env: { A: "1" } })).toEqual({ type: "stdio", command: "npx", args: ["-y", "x"], env: { A: "1" } });
    expect(toMcpServerConfig({ type: "stdio", command: "run" })).toEqual({ type: "stdio", command: "run" });
    expect(toMcpServerConfig({ type: "sse", url: "http://h/sse", headers: { K: "v" } })).toEqual({ type: "sse", url: "http://h/sse", headers: { K: "v" } });
    expect(toMcpServerConfig({ type: "http", url: "http://h/mcp" })).toEqual({ type: "http", url: "http://h/mcp" });
    expect(toMcpServerConfig({ type: "http" })).toBeUndefined();
    expect(toMcpServerConfig({ type: "carrier-pigeon", url: "x" })).toBeUndefined();
    expect(toMcpServerConfig({})).toBeUndefined();
    expect(toMcpServerConfig("npx")).toBeUndefined();
  });
});

describe("discoverMcpServers", () => {
  it("finds nothing when neither file exists", async () => {
    expect(await discoverMcpServers({ projectPath, homeDir })).toEqual({ servers: {}, invalid: {} });
  });

  it("reads .mcp.json, the user's top-level servers and the entry for the main checkout", async () => {
    await writeProjectMcp({ "chrome-devtools": { command: "chrome-mcp" } });
    await writeUserFile({
      mcpServers: { slack: { type: "http", url: "http://slack/mcp" } },
      projects: {
        [projectPath]: { mcpServers: { db: { command: "db-mcp" } } },
        "/some/other/project": { mcpServers: { other: { command: "o" } } },
      },
    });
    const found = (await discoverMcpServers({ projectPath, homeDir })).servers;
    expect(Object.keys(found).sort()).toEqual(["chrome-devtools", "db", "slack"]);
    expect(found["db"]).toEqual({ type: "stdio", command: "db-mcp" });
  });

  it("lets the project definition win over the user's on a name clash", async () => {
    await writeProjectMcp({ shared: { command: "project-version" } });
    await writeUserFile({
      mcpServers: { shared: { command: "user-version" } },
      projects: { [projectPath]: { mcpServers: { shared: { command: "user-project-version" } } } },
    });
    expect((await discoverMcpServers({ projectPath, homeDir })).servers["shared"]).toEqual({ type: "stdio", command: "project-version" });
  });

  it("never writes either file", async () => {
    await writeProjectMcp({ a: { command: "a" } });
    await writeUserFile({ mcpServers: {} });
    const read = async () => [await readFile(path.join(projectPath, ".mcp.json"), "utf8"), await readFile(path.join(homeDir, ".claude.json"), "utf8")];
    const before = await read();
    await discoverMcpServers({ projectPath, homeDir });
    expect(await read()).toEqual(before);
  });

  it("throws an error naming a file that is not valid JSON", async () => {
    await writeFile(path.join(projectPath, ".mcp.json"), "{ nope");
    await expect(discoverMcpServers({ projectPath, homeDir })).rejects.toThrow(McpDiscoveryError);
    await expect(discoverMcpServers({ projectPath, homeDir })).rejects.toThrow(/\.mcp\.json is not valid JSON/);
  });
});

describe("selectMcpServers", () => {
  const discovered = {
    servers: {
      a: { type: "stdio" as const, command: "a" },
      b: { type: "stdio" as const, command: "b" },
      c: { type: "http" as const, url: "http://c" },
    },
    invalid: { broken: "a stdio server needs a command" },
  };

  it("gives no servers without a policy or with an empty allow list", () => {
    expect(selectMcpServers(discovered, undefined)).toEqual({ servers: {}, missing: [], invalid: {} });
    expect(selectMcpServers(discovered, { allow: [], deny: ["a"] })).toEqual({ servers: {}, missing: [], invalid: {} });
  });

  it("allows named servers", () => {
    expect(Object.keys(selectMcpServers(discovered, { allow: ["b"], deny: [] }).servers)).toEqual(["b"]);
  });

  it('treats "*" as every discovered server and lets deny remove names', () => {
    expect(Object.keys(selectMcpServers(discovered, { allow: ["*"], deny: ["b"] }).servers)).toEqual(["a", "c"]);
  });

  it("reports an allowed name nothing defines, but not one that is also denied", () => {
    expect(selectMcpServers(discovered, { allow: ["a", "ghost"], deny: [] }).missing).toEqual(["ghost"]);
    expect(selectMcpServers(discovered, { allow: ["ghost"], deny: ["ghost"] }).missing).toEqual([]);
  });

  it("separates a defined but unusable server from a missing one", () => {
    const selected = selectMcpServers(discovered, { allow: ["a", "broken", "ghost"], deny: [] });
    expect(Object.keys(selected.servers)).toEqual(["a"]);
    expect(selected.missing).toEqual(["ghost"]);
    expect(selected.invalid).toEqual({ broken: "a stdio server needs a command" });
    expect(selectMcpServers(discovered, { allow: ["*"], deny: [] }).invalid).toEqual({});
  });

  it("words the block reason with the missing names and the invalid ones with their reason", () => {
    expect(unusableMcpServersReason("verify", { missing: ["ghost"], invalid: {} })).toBe(
      'MCP server "ghost" allowed for the verify step was not found in .mcp.json or ~/.claude.json',
    );
    expect(unusableMcpServersReason("verify", { missing: [], invalid: { broken: "a stdio server needs a command" } })).toBe(
      'MCP server "broken" allowed for the verify step is defined but invalid (a stdio server needs a command)',
    );
  });
});

describe("invalid definitions", () => {
  it("reports an unusable definition with its reason and lets it shadow a lower source", async () => {
    await writeProjectMcp({ shared: { type: "http" }, bad: { type: "carrier-pigeon", url: "x" } });
    await writeUserFile({ mcpServers: { shared: { command: "user-version" } } });
    const found = await discoverMcpServers({ projectPath, homeDir });
    expect(found.servers).toEqual({});
    expect(found.invalid).toEqual({ shared: "a http server needs a url", bad: 'unsupported server type "carrier-pigeon"' });
  });

  it("applies the project, then user per-project, then user top-level order", async () => {
    await writeProjectMcp({ a: { command: "project" } });
    await writeUserFile({
      mcpServers: { a: { command: "top" }, b: { command: "top" }, c: { command: "top" } },
      projects: { [projectPath]: { mcpServers: { a: { command: "per-project" }, b: { command: "per-project" } } } },
    });
    const { servers } = await discoverMcpServers({ projectPath, homeDir });
    expect([servers["a"], servers["b"], servers["c"]]).toEqual([
      { type: "stdio", command: "project" },
      { type: "stdio", command: "per-project" },
      { type: "stdio", command: "top" },
    ]);
  });
});
