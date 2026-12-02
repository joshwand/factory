import { stat } from "node:fs/promises";
import path from "node:path";
import { git } from "../git/exec.js";
import { MS_PER_SECOND, PLAN_FILE_NOTE } from "./constants.js";
import { VERIFICATION_PLAN_FILE } from "./constants.js";

/** Log format that prints a commit's author time in whole seconds. */
const COMMIT_AUTHOR_TIME_FORMAT = "%at";

export interface PlanFileCheckInput {
  /** The run's evidence folder. */
  evidenceDir: string;
  /** The run's worktree. */
  worktreePath: string;
  /** Commit the run branch started from. */
  baseSha: string;
}

/**
 * The notes line about verification-plan.md: whether it exists in the evidence folder and whether its
 * modification time is earlier than the first commit on the run branch after the base commit
 * (compared in whole seconds, the resolution of git commit times). The first commit is the oldest
 * on the first-parent chain from HEAD back to the base commit, by author time (`%at`): a merge of
 * the base branch into the run branch is not counted, and amending a commit keeps its author time.
 */
export async function checkPlanFile(input: PlanFileCheckInput): Promise<string> {
  const file = path.join(input.evidenceDir, VERIFICATION_PLAN_FILE);
  let modifiedMs: number;
  try {
    modifiedMs = (await stat(file)).mtimeMs;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return PLAN_FILE_NOTE.missing;
    throw err;
  }
  const log = await git(input.worktreePath, ["log", "--reverse", "--first-parent", `--format=${COMMIT_AUTHOR_TIME_FORMAT}`, `${input.baseSha}..HEAD`]);
  const firstCommit = log.split("\n").find((line) => line.trim() !== "");
  if (firstCommit === undefined) return PLAN_FILE_NOTE.noCommits;
  const commitMs = Number(firstCommit) * MS_PER_SECOND;
  if (Math.floor(modifiedMs / MS_PER_SECOND) * MS_PER_SECOND <= commitMs) return PLAN_FILE_NOTE.before;
  return PLAN_FILE_NOTE.after(new Date(modifiedMs).toISOString(), new Date(commitMs).toISOString());
}
