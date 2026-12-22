import { z } from "zod";

/** What a sync step saves on its step row. */
export const syncOutputSchema = z.object({
  /** unchanged: base had nothing new; merged: a merge commit was made; conflict: the merge stopped on conflicts. */
  status: z.enum(["unchanged", "merged", "conflict"]),
  /** The run's diff base before the step, and the base tip the branch now includes (or, for a conflict, is being merged with). */
  from: z.string(),
  to: z.string(),
  mergeSha: z.string().optional(),
  /** The conflicted files (conflict only). */
  files: z.array(z.string()).default([]),
  /** Whether the setup commands ran again. */
  setupRan: z.boolean().default(false),
});
export type SyncOutput = z.infer<typeof syncOutputSchema>;

/** Subject of the merge commit the sync step makes. */
export const syncMergeMessage = (targetBranch: string, branch: string): string => `Merge ${targetBranch} into ${branch}`;

/** Text of the fix step's input when a sync left conflicts: the files and what to do about them. */
export function conflictFixText(targetBranch: string, files: readonly string[], isFeatureBranch = false): string {
  return [
    `Factory merged the ${isFeatureBranch ? "feature" : "base"} branch \`${targetBranch}\` into your branch to keep it current, and the merge stopped on conflicts. The merge is in progress in your worktree and the conflicted files contain conflict markers (<<<<<<<, =======, >>>>>>>).`,
    "",
    "Conflicted files:",
    ...files.map((f) => `- ${f}`),
    "",
    "Resolve every conflict so the result keeps your change together with what the merged branch changed, remove all conflict markers, stage the files and commit the merge (`git commit --no-edit`). Do not abort the merge, rebase or reset the branch. Check that the merged code still works.",
  ].join("\n");
}

/** Text of the fix step's input when the operator asked to resolve the conflict a refused merge hit: the merge is now in progress in the worktree. */
export function refusedMergeFixText(targetBranch: string, files: readonly string[], isFeatureBranch = false): string {
  return [
    `Factory's merge of your branch into the ${isFeatureBranch ? "feature" : "base"} branch \`${targetBranch}\` was refused because of conflicts. The operator asked you to resolve them, so factory merged \`${targetBranch}\` into your branch. The merge is in progress in your worktree and the conflicted files contain conflict markers (<<<<<<<, =======, >>>>>>>).`,
    "",
    "Conflicted files:",
    ...files.map((f) => `- ${f}`),
    "",
    "Resolve every conflict so the result keeps your change together with what the merged branch changed, remove all conflict markers, stage the files and commit the merge (`git commit --no-edit`). Do not abort the merge, rebase or reset the branch. Check that the merged code still works.",
  ].join("\n");
}

/** Block reason when a conflict fix left the merge unresolved. */
export const conflictUnresolvedReason = (detail: string, files: readonly string[]): string =>
  `the fix for the merge conflict left the merge unresolved (${detail}): ${files.join(", ") || "no files listed"}`;
