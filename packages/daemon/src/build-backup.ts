import { cp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultCliPath, startDetached, type DetachResult } from "./detach.js";

/** Folder under FACTORY_HOME holding a copy of the build factoryd runs from. */
export const BUILD_BACKUP_DIRNAME = "build-backup";
const BACKUP_TMP_SUFFIX = ".tmp";
const PACKAGES_DIR = "packages";
const BACKUP_PACKAGES = ["core", "daemon", "web"];
/** Packages whose node_modules the copied build needs to load. */
const PACKAGES_WITH_DEPS = ["core", "daemon"];
const DIST_DIR = "dist";
const PACKAGE_JSON = "package.json";
const NODE_MODULES = "node_modules";
const WORKSPACE_SCOPE = "@factory";
const VERSION_FILENAME = "version.txt";
const CLI_RELATIVE_PATH = path.join(PACKAGES_DIR, "daemon", DIST_DIR, "cli.js");
const REASON_MAX_CHARS = 300;
/** Set for a factoryd started from the backup: the repository whose dist folders it should watch. */
export const REPO_ROOT_ENV_VAR = "FACTORY_REPO_ROOT";
/** Set for a factoryd started from the backup: why the newer build was not used. */
export const FALLBACK_REASON_ENV_VAR = "FACTORY_FALLBACK_REASON";
/** Set for a factoryd started from the backup: the version of the build the backup holds. */
export const FALLBACK_VERSION_ENV_VAR = "FACTORY_FALLBACK_VERSION";

export function backupDir(home: string): string {
  return path.join(home, BUILD_BACKUP_DIRNAME);
}

/** The repository this build was built in (`packages/daemon/dist/` is three levels below it); a backup-run factoryd names the real repository through the environment. */
export function repoRootDir(env: NodeJS.ProcessEnv = process.env): string {
  return env[REPO_ROOT_ENV_VAR] ?? fileURLToPath(new URL("../../../", import.meta.url));
}

/**
 * The CLI of the build on disk in the repository: the one a restart should start. A factoryd running
 * from the backup copy must not use its own neighbouring cli.js, which is the old build again.
 */
export function currentBuildCliPath(): string {
  return runsFromBackup() ? path.join(repoRootDir(), CLI_RELATIVE_PATH) : defaultCliPath();
}

/** The environment for a child that starts the build on disk: without the marker that points a backup-run factoryd at the repository. */
export function envWithoutBackupMarker(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const { [REPO_ROOT_ENV_VAR]: _marker, ...rest } = env;
  return rest;
}

/** True when this process runs from the backup copy, so it must not overwrite the backup. */
export function runsFromBackup(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[REPO_ROOT_ENV_VAR] !== undefined;
}

async function linkDependencies(repoPkg: string, backupPkg: string): Promise<void> {
  const source = path.join(repoPkg, NODE_MODULES);
  if (!existsSync(source)) return;
  const target = path.join(backupPkg, NODE_MODULES);
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source)) {
    if (entry.startsWith(".")) continue;
    if (entry === WORKSPACE_SCOPE) {
      // Workspace packages point at the copied packages, with the same relative links pnpm uses.
      const scopeTarget = path.join(target, entry);
      await mkdir(scopeTarget, { recursive: true });
      for (const name of await readdir(path.join(source, entry))) {
        const real = await realpath(path.join(source, entry, name));
        const isWorkspace = BACKUP_PACKAGES.includes(name) && path.basename(real) === name;
        await symlink(isWorkspace ? path.join("..", "..", "..", name) : real, path.join(scopeTarget, name));
      }
      continue;
    }
    await symlink(await realpath(path.join(source, entry)), path.join(target, entry));
  }
}

/**
 * Copies the dist folders and package.json files of the running build to `<home>/build-backup/`,
 * with links to the repository's dependencies, so the previous build can be started after a newer
 * one that loads but fails during startup. The copy is built beside the old one and renamed over it.
 */
export async function createBuildBackup(home: string, version: string, repoRoot: string = repoRootDir()): Promise<void> {
  const final = backupDir(home);
  const tmp = `${final}${BACKUP_TMP_SUFFIX}`;
  await rm(tmp, { recursive: true, force: true });
  for (const name of BACKUP_PACKAGES) {
    const repoPkg = path.join(repoRoot, PACKAGES_DIR, name);
    const backupPkg = path.join(tmp, PACKAGES_DIR, name);
    await mkdir(backupPkg, { recursive: true });
    await cp(path.join(repoPkg, DIST_DIR), path.join(backupPkg, DIST_DIR), { recursive: true, preserveTimestamps: true });
    await cp(path.join(repoPkg, PACKAGE_JSON), path.join(backupPkg, PACKAGE_JSON));
    if (PACKAGES_WITH_DEPS.includes(name)) await linkDependencies(repoPkg, backupPkg);
  }
  await writeFile(path.join(tmp, VERSION_FILENAME), version);
  await rm(final, { recursive: true, force: true });
  await rename(tmp, final);
}

export async function removeBuildBackup(home: string): Promise<void> {
  await rm(backupDir(home), { recursive: true, force: true });
}

/** First line of a failure message, capped, for a status line or an environment variable. */
export function shortReason(reason: string): string {
  return (reason.split("\n")[0] ?? "").slice(0, REASON_MAX_CHARS);
}

/**
 * Starts factoryd detached from the backup copy of the previous build. It watches the real
 * repository's dist folders and reports `reason` as its build error. Throws when there is no backup.
 */
export async function startPreviousBuild(home: string, reason: string, repoRoot: string = repoRootDir()): Promise<DetachResult> {
  const cliPath = path.join(backupDir(home), CLI_RELATIVE_PATH);
  if (!existsSync(cliPath)) throw new Error(`no backup of the previous build at ${backupDir(home)}`);
  const version = (await readFile(path.join(backupDir(home), VERSION_FILENAME), "utf8")).trim();
  return startDetached({
    home,
    cliPath,
    env: { ...process.env, [REPO_ROOT_ENV_VAR]: repoRoot, [FALLBACK_REASON_ENV_VAR]: shortReason(reason), [FALLBACK_VERSION_ENV_VAR]: version },
  });
}
