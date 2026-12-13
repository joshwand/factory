import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CONCURRENCY_LIMIT,
  DEFAULT_LIVE_CHECK_USD,
  ensureFactoryHome,
  loadGlobalConfig,
  loadProject,
  loadProjects,
  OLD_VERIFY_APP_MCP_MESSAGE,
  OLD_VERIFY_LIST_MESSAGE,
  URL_PORT_NEEDS_START_MESSAGE,
  globalConfigSchema,
  projectConfigSchema,
  REVIEW_MODEL_MATCHES_IMPLEMENT_MESSAGE,
  resolveFactoryHome,
  substitutePort,
} from "./index.js";

const STATUSES = ["To Do", "Next Up", "In Progress", "Pending Review", "Done"];
const STATUS_MAP_YML = `statusMap: { ready: "Next Up", active: "In Progress", review: "Pending Review", done: "Done" }
`;
const FACTORY_YML = `
statusMap: { ready: "Next Up", active: "In Progress", review: "Pending Review", done: "Done" }
verify:
  tests: "pytest -q"
  app:
    start: "./dev.sh --port {port}"
    url: "http://127.0.0.1:{port}"
    instructions: "log in as the demo user"
steps:
  implement: { mcp: { allow: ["*"], deny: ["slack"] } }
  verify: { mcp: { allow: ["chrome-devtools"] } }
`;

let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "factory-config-"));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

async function project(name: string, opts: { backlogAt?: string; backlogYml?: string; factory?: string | null }) {
  const root = path.join(tmp, name);
  await mkdir(root, { recursive: true });
  if (opts.backlogAt) {
    const file = path.join(root, opts.backlogAt);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, opts.backlogYml ?? `statuses: ${JSON.stringify(STATUSES)}\n`);
  }
  if (opts.factory !== null) await writeFile(path.join(root, "factory.yml"), opts.factory ?? FACTORY_YML);
  return root;
}

describe("factory home", () => {
  it("prefers FACTORY_HOME, else ~/.factory", () => {
    expect(resolveFactoryHome({ env: { FACTORY_HOME: "/x/y" } })).toBe("/x/y");
    expect(resolveFactoryHome({ env: {}, homeDir: "/h" })).toBe("/h/.factory");
  });

  it("creates the home with a default config once and never overwrites", async () => {
    const home = path.join(tmp, "home", ".factory");
    const first = await ensureFactoryHome(home);
    expect(first.created).toBe(true);
    await writeFile(first.configPath, "webPort: 5000\n");
    expect((await ensureFactoryHome(home)).created).toBe(false);
    expect(await readFile(first.configPath, "utf8")).toBe("webPort: 5000\n");
    const loaded = await loadGlobalConfig(home);
    expect(loaded).toMatchObject({ ok: true, value: { webPort: 5000, concurrencyLimit: DEFAULT_CONCURRENCY_LIMIT, models: { review: "opus" } } });
  });

  it("reports an invalid global config field", async () => {
    await writeFile(path.join(tmp, "config.yml"), "webPort: 99999999\n");
    const r = await loadGlobalConfig(tmp);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatchObject({ code: "invalid-schema", field: "webPort" });
  });
});

describe("loadProject auto_commit", () => {
  const withSetting = (line: string) => `statuses: ${JSON.stringify(STATUSES)}\n${line}`;

  it("reads Backlog's auto_commit setting, defaulting to false", async () => {
    const on = await loadProject(await project("on", { backlogAt: "backlog/config.yml", backlogYml: withSetting("auto_commit: true\n") }));
    const off = await loadProject(await project("off", { backlogAt: "backlog/config.yml", backlogYml: withSetting("auto_commit: false\n") }));
    const unset = await loadProject(await project("unset", { backlogAt: "backlog/config.yml" }));
    const text = await loadProject(await project("text", { backlogAt: "backlog/config.yml", backlogYml: withSetting('auto_commit: "true"\n') }));
    expect([on, off, unset, text].map((r) => r.enabled && r.autoCommit)).toEqual([true, false, false, false]);
  });
});

describe("loadProject", () => {
  it("loads a valid project with defaults applied", async () => {
    const root = await project("a", { backlogAt: "backlog/config.yml" });
    const r = await loadProject(root);
    expect(r.enabled).toBe(true);
    if (r.enabled) {
      expect(r.config.baseBranch).toBe("main");
      expect(r.config.trigger).toEqual({ assignee: "@factory", status: "ready" });
      expect(r.config.review.maxFixRounds).toBe(2);
      expect(r.config.verify).toEqual({
        tests: "pytest -q",
        app: { start: "./dev.sh --port {port}", url: "http://127.0.0.1:{port}", instructions: "log in as the demo user" },
        liveCheckUsd: DEFAULT_LIVE_CHECK_USD,
      });
      expect(r.config.steps.implement?.mcp).toEqual({ allow: ["*"], deny: ["slack"] });
      expect(r.config.steps.verify?.mcp).toEqual({ allow: ["chrome-devtools"], deny: [] });
      expect(r.statuses).toEqual(STATUSES);
    }
  });

  it("supports the .backlog/ and root backlog.config.yml layouts", async () => {
    const dot = await loadProject(await project("dot", { backlogAt: ".backlog/config.yml" }));
    expect(dot.enabled).toBe(true);
    const rootCfg = await loadProject(await project("rootcfg", { backlogAt: "backlog.config.yml" }));
    expect(rootCfg.enabled).toBe(true);
  });

  it("honours backlog_directory", async () => {
    const root = await project("custom", {
      backlogAt: "backlog.config.yml",
      backlogYml: "backlog_directory: tasks-dir\n",
    });
    await mkdir(path.join(root, "tasks-dir"));
    await writeFile(path.join(root, "tasks-dir", "config.yml"), `statuses: ${JSON.stringify(STATUSES)}\n`);
    const r = await loadProject(root);
    expect(r.enabled).toBe(true);
    if (r.enabled) {
      expect(r.backlogConfigPath).toContain("tasks-dir");
      expect(r.backlogDir).toBe("tasks-dir");
    }
  });

  it("exposes the backlog folder relative to the project root for each layout", async () => {
    const dirOf = async (name: string, backlogAt: string) => {
      const r = await loadProject(await project(name, { backlogAt }));
      return r.enabled ? r.backlogDir : undefined;
    };
    expect(await dirOf("d1", "backlog/config.yml")).toBe("backlog");
    expect(await dirOf("d2", ".backlog/config.yml")).toBe(".backlog");
    expect(await dirOf("d3", "backlog.config.yml")).toBe("backlog");
  });

  it("disables a project whose statusMap value is not in statuses", async () => {
    const root = await project("bad", {
      backlogAt: "backlog/config.yml",
      backlogYml: 'statuses: ["To Do", "Up Next", "In Progress", "Pending Review", "Done"]\n',
    });
    const r = await loadProject(root);
    expect(r.enabled).toBe(false);
    if (!r.enabled) {
      expect(r.errors).toEqual([expect.objectContaining({ code: "status-not-in-backlog", field: "statusMap.ready" })]);
    }
  });

  it("reports invalid YAML naming the file", async () => {
    const root = await project("yaml", { backlogAt: "backlog/config.yml", factory: "statusMap: [unclosed\n" });
    const r = await loadProject(root);
    expect(r.enabled).toBe(false);
    if (!r.enabled) expect(r.errors[0]).toMatchObject({ code: "invalid-yaml", file: path.join(root, "factory.yml") });
  });

  it("reports a missing factory.yml and a schema error with its field", async () => {
    const missing = await loadProject(await project("nofactory", { backlogAt: "backlog/config.yml", factory: null }));
    expect(missing.enabled).toBe(false);
    if (!missing.enabled) expect(missing.errors[0]).toMatchObject({ code: "file-missing" });

    const badRoot = await project("badschema", {
      backlogAt: "backlog/config.yml",
      factory: FACTORY_YML + "budgets: { perRunUsd: -1 }\n",
    });
    const bad = await loadProject(badRoot);
    expect(bad.enabled).toBe(false);
    if (!bad.enabled) expect(bad.errors[0]).toMatchObject({ code: "invalid-schema", field: "budgets.perRunUsd" });
  });

  it("rejects the old list-shaped verify with a message that says what to use", async () => {
    const root = await project("oldverify", {
      backlogAt: "backlog/config.yml",
      factory: `${STATUS_MAP_YML}verify:\n  - kind: commands\n    commands: ["pytest -q"]\n`,
    });
    const r = await loadProject(root);
    expect(r.enabled).toBe(false);
    if (!r.enabled) {
      expect(r.errors[0]).toMatchObject({ code: "invalid-schema", field: "verify", message: OLD_VERIFY_LIST_MESSAGE });
      expect(r.errors[0]!.message).toContain("old list of verify steps");
    }
  });

  it("defaults verify.liveCheckUsd to $2, takes a positive amount and rejects zero or less", async () => {
    expect(DEFAULT_LIVE_CHECK_USD).toBe(2);
    const set = await loadProject(await project("livecheck", { backlogAt: "backlog/config.yml", factory: `${STATUS_MAP_YML}verify: { liveCheckUsd: 5 }\n` }));
    expect(set.enabled && set.config.verify.liveCheckUsd).toBe(5);
    const unset = await loadProject(await project("livecheckdefault", { backlogAt: "backlog/config.yml", factory: STATUS_MAP_YML }));
    expect(unset.enabled && unset.config.verify.liveCheckUsd).toBe(DEFAULT_LIVE_CHECK_USD);
    for (const amount of [0, -1]) {
      const bad = await loadProject(await project(`livecheckbad${amount}`, { backlogAt: "backlog/config.yml", factory: `${STATUS_MAP_YML}verify: { liveCheckUsd: ${amount} }\n` }));
      expect(bad.enabled).toBe(false);
      if (!bad.enabled) expect(bad.errors[0]).toMatchObject({ code: "invalid-schema", field: "verify.liveCheckUsd" });
    }
  });

  it("requires a url when verify.app is given, and makes start optional", async () => {
    const noUrl = await loadProject(
      await project("nourl", { backlogAt: "backlog/config.yml", factory: `${STATUS_MAP_YML}verify:\n  app:\n    start: "npm start"\n` }),
    );
    expect(noUrl.enabled).toBe(false);
    if (!noUrl.enabled) expect(noUrl.errors[0]).toMatchObject({ field: "verify.app.url" });
    const noStart = await loadProject(
      await project("nostart", { backlogAt: "backlog/config.yml", factory: `${STATUS_MAP_YML}verify:\n  app:\n    url: "http://localhost:3000"\n` }),
    );
    expect(noStart.enabled && noStart.config.verify.app).toEqual({ url: "http://localhost:3000" });
  });

  const withYaml = async (name: string, extra: string) =>
    loadProject(await project(name, { backlogAt: "backlog/config.yml", factory: `${STATUS_MAP_YML}${extra}` }));

  it.each([
    ["steps: { verfy: { mcp: { allow: [a] } } }\n", "steps", "verfy"],
    ["steps: { verify: { mpc: { allow: [a] } } }\n", "steps.verify", "mpc"],
    ["steps: { verify: { mcp: { deni: [a] } } }\n", "steps.verify.mcp", "deni"],
    ["verify: { test: 'x' }\n", "verify", "test"],
    ["featureBranch: { optoutLabel: x }\n", "featureBranch", "optoutLabel"],
    ["verify: { app: { url: 'http://x', start_cmd: 'y' } }\n", "verify.app", "start_cmd"],
  ])("rejects an unknown key, naming it: %s", async (yaml, field, key) => {
    const r = await withYaml(`strict-${key}`, yaml);
    expect(r.enabled).toBe(false);
    if (!r.enabled) {
      expect(r.errors[0]).toMatchObject({ code: "invalid-schema", field });
      expect(r.errors[0]!.message).toContain(key);
    }
  });

  it("reads featureBranch.optOutLabel, defaulting to no-feature-branch", async () => {
    const unset = await withYaml("fb-unset", "");
    const custom = await withYaml("fb-custom", "featureBranch:\n  optOutLabel: solo\n");
    expect(unset.enabled && unset.config.featureBranch).toEqual({ optOutLabel: "no-feature-branch" });
    expect(custom.enabled && custom.config.featureBranch).toEqual({ optOutLabel: "solo" });
  });

  it("points verify.app.mcp at steps.verify.mcp", async () => {
    const r = await withYaml("appmcp", "verify:\n  app:\n    url: http://x\n    mcp: [chrome-devtools]\n");
    expect(r.enabled).toBe(false);
    if (!r.enabled) {
      expect(r.errors[0]).toMatchObject({ field: "verify.app", message: OLD_VERIFY_APP_MCP_MESSAGE });
      expect(r.errors[0]!.message).toContain("steps.verify.mcp");
    }
  });

  it("requires start when verify.app.url has a {port} placeholder", async () => {
    const bad = await withYaml("portnostart", "verify:\n  app:\n    url: 'http://127.0.0.1:{port}/'\n");
    expect(bad.enabled).toBe(false);
    if (!bad.enabled) expect(bad.errors[0]).toMatchObject({ field: "verify.app.url", message: URL_PORT_NEEDS_START_MESSAGE });
    const ok = await withYaml("portstart", "verify:\n  app:\n    start: 'serve {port}'\n    url: 'http://127.0.0.1:{port}/'\n");
    expect(ok.enabled).toBe(true);
  });

  it("defaults verify to the live-check allowance alone and steps to none when absent", async () => {
    const r = await loadProject(await project("bare", { backlogAt: "backlog/config.yml", factory: STATUS_MAP_YML }));
    expect(r.enabled && r.config.verify).toEqual({ liveCheckUsd: DEFAULT_LIVE_CHECK_USD });
    expect(r.enabled && r.config.steps).toEqual({});
    expect(r.enabled && r.config.models).toBeUndefined();
  });

  it("defaults the concurrency limits to 3 overall and 1 per project and rejects values that are not positive integers", () => {
    const statusMap = { ready: "a", active: "b", review: "c", done: "d" };
    expect(globalConfigSchema.parse({}).concurrencyLimit).toBe(3);
    expect(projectConfigSchema.parse({ statusMap }).concurrencyLimit).toBe(1);
    expect(projectConfigSchema.parse({ statusMap, concurrencyLimit: 2 }).concurrencyLimit).toBe(2);
    for (const bad of [0, -1, 1.5, "2"]) {
      expect(globalConfigSchema.safeParse({ concurrencyLimit: bad }).success).toBe(false);
      expect(projectConfigSchema.safeParse({ statusMap, concurrencyLimit: bad }).success).toBe(false);
    }
  });

  it("defaults restartOnNewBuild to true, accepts false and rejects non-booleans", () => {
    expect(globalConfigSchema.parse({}).restartOnNewBuild).toBe(true);
    expect(globalConfigSchema.parse({ restartOnNewBuild: false }).restartOnNewBuild).toBe(false);
    for (const bad of ["no", 0, null]) expect(globalConfigSchema.safeParse({ restartOnNewBuild: bad }).success).toBe(false);
  });

  it("keeps a models block with only implement and review valid; models.verify is optional", () => {
    const statusMap = { ready: "a", active: "b", review: "c", done: "d" };
    const withoutVerify = projectConfigSchema.parse({ statusMap, models: { implement: "x", review: "y" } });
    expect(withoutVerify.models?.verify).toBeUndefined();
    // models.fix was removed: the fix step runs on the implement model. An old config that still has it loads, and the key is dropped.
    const oldConfig = projectConfigSchema.parse({ statusMap, models: { implement: "x", review: "y", fix: "z" } });
    expect(oldConfig.models).not.toHaveProperty("fix");
    const withVerify = projectConfigSchema.parse({ statusMap, models: { verify: "v" } });
    expect(withVerify.models).toMatchObject({ verify: "v", implement: "sonnet" });
  });

  it("accepts models.plan in a project block and the global models, and leaves it unset by default", () => {
    const statusMap = { ready: "a", active: "b", review: "c", done: "d" };
    expect(projectConfigSchema.parse({ statusMap, models: { plan: "p" } }).models?.plan).toBe("p");
    expect(projectConfigSchema.parse({ statusMap, models: { implement: "x", review: "y" } }).models?.plan).toBeUndefined();
    expect(globalConfigSchema.parse({ models: { plan: "p" } }).models.plan).toBe("p");
    expect(globalConfigSchema.parse({}).models.plan).toBeUndefined();
  });

  it("rejects a review model equal to the implement model, in a project block and the global models", () => {
    const statusMap = { ready: "a", active: "b", review: "c", done: "d" };
    const project = projectConfigSchema.safeParse({ statusMap, models: { implement: "opus", review: "opus" } });
    expect(project.success).toBe(false);
    expect(!project.success && project.error.issues[0]).toMatchObject({ path: ["models", "review"], message: REVIEW_MODEL_MATCHES_IMPLEMENT_MESSAGE });
    expect(projectConfigSchema.safeParse({ statusMap, models: { implement: "Opus ", review: "opus" } }).success).toBe(false);
    // The defaults conflict when only the implement model is set to the default review model.
    expect(projectConfigSchema.safeParse({ statusMap, models: { implement: "opus" } }).success).toBe(false);
    expect(globalConfigSchema.safeParse({ models: { review: "sonnet" } }).success).toBe(false);
    expect(globalConfigSchema.safeParse({ models: { implement: "haiku", review: "opus" } }).success).toBe(true);
    expect(globalConfigSchema.safeParse({}).success).toBe(true);
  });

  it("loads other projects when one is invalid", async () => {
    const good = await project("good", { backlogAt: "backlog/config.yml" });
    const bad = await project("none", { factory: null });
    const [a, b] = await loadProjects([good, bad]);
    expect(a?.enabled).toBe(true);
    expect(b?.enabled).toBe(false);
    if (b && !b.enabled) expect(b.errors.map((e) => e.code)).toEqual(["file-missing", "backlog-config-missing"]);
  });
});

describe("substitutePort", () => {
  it("replaces every placeholder", () => {
    expect(substitutePort("a --port {port} http://h:{port}", 4100)).toBe("a --port 4100 http://h:4100");
  });
});
