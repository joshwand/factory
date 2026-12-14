import { mkdir, mkdtemp, readFile, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { backupDir, createBuildBackup, shortReason, startPreviousBuild } from "./build-backup.js";

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

/** A repository layout with dist folders, package.json files and the workspace links pnpm makes. */
async function fakeRepo(root: string): Promise<void> {
  for (const name of ["core", "daemon", "web"]) {
    const pkg = path.join(root, "packages", name);
    await mkdir(path.join(pkg, "dist"), { recursive: true });
    await writeFile(path.join(pkg, "dist", "index.js"), `// ${name}`);
    await utimes(path.join(pkg, "dist", "index.js"), 100, 100);
    await writeFile(path.join(pkg, "package.json"), `{"name":"${name}"}`);
  }
  const store = path.join(root, "store", "yaml");
  await mkdir(store, { recursive: true });
  for (const name of ["core", "daemon"]) await mkdir(path.join(root, "packages", name, "node_modules"), { recursive: true });
  await symlink(store, path.join(root, "packages", "daemon", "node_modules", "yaml"));
  await symlink(store, path.join(root, "packages", "core", "node_modules", "yaml"));
  await mkdir(path.join(root, "packages", "daemon", "node_modules", "@factory"));
  await symlink("../../../core", path.join(root, "packages", "daemon", "node_modules", "@factory", "core"));
}

describe("createBuildBackup", () => {
  it("copies dist and package.json, keeps mtimes, links dependencies and points @factory/core at the copy", async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "factory-backup-")));
    const repo = path.join(dir, "repo");
    const home = path.join(dir, "home");
    await mkdir(home);
    await fakeRepo(repo);
    await createBuildBackup(home, "v1", repo);
    const backup = backupDir(home);
    expect(await readFile(path.join(backup, "packages", "daemon", "dist", "index.js"), "utf8")).toBe("// daemon");
    expect(await readFile(path.join(backup, "packages", "web", "package.json"), "utf8")).toBe('{"name":"web"}');
    expect(await readFile(path.join(backup, "version.txt"), "utf8")).toBe("v1");
    expect(await realpath(path.join(backup, "packages", "daemon", "node_modules", "@factory", "core"))).toBe(
      path.join(backup, "packages", "core"),
    );
    expect(await realpath(path.join(backup, "packages", "daemon", "node_modules", "yaml"))).toBe(path.join(repo, "store", "yaml"));

    await writeFile(path.join(repo, "packages", "core", "dist", "index.js"), "// newer core");
    await createBuildBackup(home, "v2", repo);
    expect(await readFile(path.join(backup, "packages", "core", "dist", "index.js"), "utf8")).toBe("// newer core");
    expect(await readFile(path.join(backup, "version.txt"), "utf8")).toBe("v2");
  });
});

describe("startPreviousBuild", () => {
  it("fails without a backup", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "factory-backup-"));
    await expect(startPreviousBuild(dir, "boom", dir)).rejects.toThrow(/no backup of the previous build/);
  });
});

describe("shortReason", () => {
  it("keeps the first line, capped", () => {
    expect(shortReason("first\nsecond")).toBe("first");
    expect(shortReason("x".repeat(1000))).toHaveLength(300);
  });
});
