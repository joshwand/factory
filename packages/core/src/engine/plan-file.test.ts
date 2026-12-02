import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { git } from "../git/exec.js";
import { gitIn, makeGitRepo } from "../watcher/test-helpers.js";
import { PLAN_FILE_NOTE } from "./constants.js";
import { checkPlanFile } from "./plan-file.js";
import { VERIFICATION_PLAN_FILE } from "./constants.js";

const SECONDS = 1000;
let repo: string;
let evidenceDir: string;
let baseSha: string;

beforeEach(async () => {
  repo = await makeGitRepo("factory-plan-file-repo-");
  evidenceDir = await mkdtemp(join(tmpdir(), "factory-plan-file-evidence-"));
  baseSha = (await git(repo, ["rev-parse", "HEAD"])).trim();
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
  await rm(evidenceDir, { recursive: true, force: true });
});

const secondsAgo = (seconds: number): Date => new Date(Date.now() - seconds * SECONDS);

/** Commits with the given author and committer time (seconds before now). */
async function commitAt(secondsBefore: number, message: string, ...extra: string[]): Promise<void> {
  const stamp = secondsAgo(secondsBefore).toISOString();
  const saved = { author: process.env.GIT_AUTHOR_DATE, committer: process.env.GIT_COMMITTER_DATE };
  process.env.GIT_AUTHOR_DATE = stamp;
  process.env.GIT_COMMITTER_DATE = stamp;
  try {
    await gitIn(repo, "commit", "-q", "--allow-empty", "-m", message, ...extra);
  } finally {
    if (saved.author === undefined) delete process.env.GIT_AUTHOR_DATE;
    else process.env.GIT_AUTHOR_DATE = saved.author;
    if (saved.committer === undefined) delete process.env.GIT_COMMITTER_DATE;
    else process.env.GIT_COMMITTER_DATE = saved.committer;
  }
}

async function planFileSavedAt(secondsBefore: number): Promise<void> {
  const file = join(evidenceDir, VERIFICATION_PLAN_FILE);
  await writeFile(file, "plan");
  await utimes(file, secondsAgo(secondsBefore), secondsAgo(secondsBefore));
}

const check = () => checkPlanFile({ evidenceDir, worktreePath: repo, baseSha });

describe("checkPlanFile first commit", () => {
  it("does not count a merge from the base branch made after the base commit", async () => {
    await gitIn(repo, "checkout", "-q", "-b", "run");
    await commitAt(1000, "first run commit");
    await gitIn(repo, "checkout", "-q", "main");
    await commitAt(5000, "base moved on");
    await gitIn(repo, "checkout", "-q", "run");
    await gitIn(repo, "merge", "-q", "--no-ff", "-m", "merge main", "main");
    await planFileSavedAt(3000);
    expect(await check()).toBe(PLAN_FILE_NOTE.before);
  });

  it("uses the original author time of an amended first commit", async () => {
    await gitIn(repo, "checkout", "-q", "-b", "run");
    await commitAt(1000, "first run commit");
    await gitIn(repo, "commit", "-q", "--amend", "--no-edit", "--allow-empty");
    await planFileSavedAt(500);
    expect(await check()).toMatch(/^Plan file: written after the first commit /);
  });
});
