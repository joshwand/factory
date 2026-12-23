import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { AUTO_COMMIT_WARNING_MESSAGE, type GlobalConfig, Store, WARNING_KINDS, type WatchedProject } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFactoryd } from "./factoryd.js";
import { silentLogger } from "./logger.js";
import { ProjectStatusRegistry, syncProjects } from "./projects-sync.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

const STATUSES = '["To Do", "Up Next", "In Progress", "Pending Review", "Done"]';
const FACTORY_YML = `statusMap: { ready: "Up Next", active: "In Progress", review: "Pending Review", done: "Done" }\n`;

/** Records each sync call instead of spawning backlog watchers. */
class FakeWatchers {
  calls: string[][] = [];
  stopped = 0;
  async sync(projects: readonly WatchedProject[]): Promise<void> {
    this.calls.push(projects.map((p) => p.path));
  }
  async stopAll(): Promise<void> {
    this.stopped += 1;
  }
}

async function makeProject(root: string, name: string, factoryYml: string | null): Promise<string> {
  const dir = path.join(root, name);
  await mkdir(path.join(dir, "backlog"), { recursive: true });
  await writeFile(path.join(dir, "backlog", "config.yml"), `statuses: ${STATUSES}\n`);
  if (factoryYml !== null) await writeFile(path.join(dir, "factory.yml"), factoryYml);
  return dir;
}

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 25));
  }
}

let home: string;
let projectsRoot: string;
beforeEach(async () => {
  home = await makeTempHome();
  projectsRoot = await makeTempHome();
});
afterEach(async () => {
  await removeDir(home);
  await removeDir(projectsRoot);
});

describe("auto_commit warning", () => {
  it("sets the auto-commit project warning when Backlog auto_commit is on and clears it when off", async () => {
    const dir = await makeProject(projectsRoot, "ac", FACTORY_YML);
    const backlogConfig = path.join(dir, "backlog", "config.yml");
    const store = Store.open(":memory:");
    try {
      const sync = () => syncProjects({ projects: [dir] } as GlobalConfig, store, new FakeWatchers(), silentLogger);
      const warnings = () => store.listProjectWarnings(store.getProjectByPath(dir)!.id);

      await sync();
      expect(warnings()).toEqual([]);

      await writeFile(backlogConfig, `statuses: ${STATUSES}\nauto_commit: true\n`);
      await sync();
      expect(warnings().map((w) => [w.kind, w.message])).toEqual([[WARNING_KINDS.autoCommit, AUTO_COMMIT_WARNING_MESSAGE]]);

      await writeFile(backlogConfig, `statuses: ${STATUSES}\nauto_commit: false\n`);
      await sync();
      expect(warnings()).toEqual([]);
    } finally {
      store.close();
    }
  });
});

describe("project cleanup in syncProjects", () => {
  it("clears the auto-commit warning when the project becomes disabled", async () => {
    const dir = await makeProject(projectsRoot, "dis", FACTORY_YML);
    await writeFile(path.join(dir, "backlog", "config.yml"), `statuses: ${STATUSES}\nauto_commit: true\n`);
    const store = Store.open(":memory:");
    try {
      const sync = () => syncProjects({ projects: [dir] } as GlobalConfig, store, new FakeWatchers(), silentLogger);
      await sync();
      const id = store.getProjectByPath(dir)!.id;
      expect(store.listProjectWarnings(id)).toHaveLength(1);
      await writeFile(path.join(dir, "factory.yml"), "statusMap: [broken\n");
      await sync();
      expect(store.getProjectByPath(dir)?.enabled).toBe(false);
      expect(store.listProjectWarnings(id)).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("marks store rows whose path left config.yml as disabled", async () => {
    const keep = await makeProject(projectsRoot, "keep", FACTORY_YML);
    const gone = await makeProject(projectsRoot, "gone", FACTORY_YML);
    const store = Store.open(":memory:");
    try {
      await syncProjects({ projects: [keep, gone] } as GlobalConfig, store, new FakeWatchers(), silentLogger);
      expect(store.getProjectByPath(gone)?.enabled).toBe(true);
      await syncProjects({ projects: [keep] } as GlobalConfig, store, new FakeWatchers(), silentLogger);
      expect(store.getProjectByPath(gone)?.enabled).toBe(false);
      expect(store.getProjectByPath(keep)?.enabled).toBe(true);
    } finally {
      store.close();
    }
  });
});

describe("configured project paths", () => {
  it("tracks only the paths currently listed in config.yml, including invalid ones", async () => {
    const keep = await makeProject(projectsRoot, "keep", FACTORY_YML);
    const gone = await makeProject(projectsRoot, "gone", FACTORY_YML);
    const broken = await makeProject(projectsRoot, "broken", "statusMap: nope\n");
    const store = Store.open(":memory:");
    try {
      const registry = new ProjectStatusRegistry();
      await syncProjects({ projects: [keep, gone, broken] } as GlobalConfig, store, new FakeWatchers(), silentLogger, registry);
      expect([keep, gone, broken].map((p) => registry.isConfigured(p))).toEqual([true, true, true]);
      await syncProjects({ projects: [keep, broken] } as GlobalConfig, store, new FakeWatchers(), silentLogger, registry);
      expect([keep, gone, broken].map((p) => registry.isConfigured(p))).toEqual([true, false, true]);
    } finally {
      store.close();
    }
  });
});

describe("factoryd project syncing", () => {
  it("watches valid projects at startup and records invalid ones as disabled", async () => {
    const good = await makeProject(projectsRoot, "good", FACTORY_YML);
    const bad = await makeProject(projectsRoot, "bad", null);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${good}\n  - ${bad}\n`);
    const watchers = new FakeWatchers();
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, watchers });
    try {
      expect(watchers.calls).toEqual([[good]]);
      const badRow = daemon.store.getProjectByPath(bad);
      expect(badRow?.enabled).toBe(false);
      expect(badRow?.lastError).toContain("factory.yml");
    } finally {
      await daemon.shutdown();
    }
    expect(watchers.stopped).toBe(1);
  });

  it("re-syncs when config.yml changes", async () => {
    const a = await makeProject(projectsRoot, "a", FACTORY_YML);
    const b = await makeProject(projectsRoot, "b", FACTORY_YML);
    await writeFile(path.join(home, "config.yml"), `projects:\n  - ${a}\n`);
    const watchers = new FakeWatchers();
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, watchers });
    try {
      expect(watchers.calls).toEqual([[a]]);
      await writeFile(path.join(home, "config.yml"), `projects:\n  - ${a}\n  - ${b}\n`);
      await waitFor(() => watchers.calls.length >= 2);
      expect(watchers.calls.at(-1)).toEqual([a, b]);
    } finally {
      await daemon.shutdown();
    }
  });
});

describe("project statuses for the API", () => {
  it("records each enabled project's statuses in Backlog order with its done status, and none for disabled ones", async () => {
    const good = await makeProject(projectsRoot, "good", FACTORY_YML);
    const bad = await makeProject(projectsRoot, "bad", "statusMap: [broken\n");
    const store = Store.open(":memory:");
    try {
      const registry = new ProjectStatusRegistry();
      await syncProjects({ projects: [good, bad] } as GlobalConfig, store, new FakeWatchers(), silentLogger, registry);
      expect(registry.get(good)).toEqual({ statuses: ["To Do", "Up Next", "In Progress", "Pending Review", "Done"], doneStatus: "Done", triggerAssignee: "@factory" });
      expect(registry.get(bad)).toEqual({ statuses: [], doneStatus: null, triggerAssignee: null });
    } finally {
      store.close();
    }
  });
});
