import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { WatchedProject } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFactoryd } from "./factoryd.js";
import { silentLogger } from "./logger.js";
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
