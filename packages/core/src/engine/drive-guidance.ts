import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { GUIDANCE_FILES, SKILL_FILE, VERIFICATION_SKILL_DIR } from "./constants.js";

/** What the repo offers verify for driving the real app, or what is missing. */
export type GuidanceCheck = { found: true; source: string } | { found: false; missing: string };

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === "ENOENT" || (err as NodeJS.ErrnoException).code === "ENOTDIR";

async function nonEmptyFile(file: string): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false;
    return (await readFile(file, "utf8")).trim() !== "";
  } catch (err) {
    if (isMissing(err)) return false;
    throw err;
  }
}

/** The first skill folder under the skills directory whose SKILL.md is not empty, as its folder name. */
async function firstSkill(repo: string): Promise<string | undefined> {
  let names: string[];
  try {
    names = (await readdir(path.join(repo, VERIFICATION_SKILL_DIR))).sort();
  } catch (err) {
    if (isMissing(err)) return undefined;
    throw err;
  }
  for (const name of names) {
    if (await nonEmptyFile(path.join(repo, VERIFICATION_SKILL_DIR, name, SKILL_FILE))) return name;
  }
  return undefined;
}

/**
 * Whether the repo gives verify a documented way to drive the real app: instructions in the project
 * config, a skill under .claude/skills, or a non-empty CLAUDE.md or AGENTS.md. This only checks that
 * guidance exists; the verify agent reports whether it was enough to drive the app.
 */
export async function checkDriveGuidance(repo: string, configInstructions: string | undefined): Promise<GuidanceCheck> {
  if (configInstructions?.trim()) return { found: true, source: "verify.app.instructions in the project config" };
  const skill = await firstSkill(repo);
  if (skill) return { found: true, source: `${VERIFICATION_SKILL_DIR}/${skill}/${SKILL_FILE}` };
  for (const file of GUIDANCE_FILES) {
    if (await nonEmptyFile(path.join(repo, file))) return { found: true, source: file };
  }
  return {
    found: false,
    missing: `no skill with a ${SKILL_FILE} under ${VERIFICATION_SKILL_DIR}, no non-empty ${GUIDANCE_FILES.join(" or ")} and no verify.app.instructions in the project config`,
  };
}
