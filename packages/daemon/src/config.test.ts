import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { GLOBAL_CONFIG_FILENAME, type GlobalConfig, type Result, loadGlobalConfig } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigWatcher } from "./config-watcher.js";
import { addProject, removeProject } from "./projects-config.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

let home: string;
let configFile: string;
beforeEach(async () => {
  home = await makeTempHome();
  configFile = path.join(home, GLOBAL_CONFIG_FILENAME);
  await writeFile(configFile, "# my comment\nprojects: []\nwebPort: 4747 # keep me\n");
});
afterEach(async () => {
  await removeDir(home);
});

describe("projects add and remove", () => {
  it("edits config.yml preserving comments", async () => {
    const dir = path.join(home, "proj");
    expect((await addProject(home, dir)).added).toBe(true);
    expect((await addProject(home, dir)).added).toBe(false);
    let text = await readFile(configFile, "utf8");
    expect(text).toContain("# my comment");
    expect(text).toContain("# keep me");
    const loaded = await loadGlobalConfig(home);
    expect(loaded.ok && loaded.value.projects).toEqual([(await addProject(home, dir)).path]);

    expect((await removeProject(home, dir)).removed).toBe(true);
    expect((await removeProject(home, dir)).removed).toBe(false);
    text = await readFile(configFile, "utf8");
    expect(text).toContain("# my comment");
    expect(text).toContain("# keep me");
    const after = await loadGlobalConfig(home);
    expect(after.ok && after.value.projects).toEqual([]);
  });
});

describe("ConfigWatcher", () => {
  it("emits a reloaded config when config.yml changes", async () => {
    const watcher = new ConfigWatcher(home, undefined, 20);
    const received = new Promise<Result<GlobalConfig>>((resolve) => watcher.subscribe(resolve));
    watcher.start();
    try {
      await addProject(home, path.join(home, "proj"));
      const result = await received;
      expect(result.ok && result.value.projects.length).toBe(1);
    } finally {
      watcher.stop();
    }
  });
});
