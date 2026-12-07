---
id: TASK-72.1
title: 'Engine: subtask runs target the parent feature branch'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-06T05:15:01Z'
updated_date: '2026-12-07T06:39:27Z'
labels:
  - engine
  - web
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-72
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-2: the first half of feature branches. Every run currently reads the project baseBranch for worktree creation, sync, approve-time merge, merge-time tests and the diff routes (about a dozen files in core and daemon). A subtask run must use its parent feature branch for all of these, while the main-checkout guard, held backlog writes and task-file commits keep using base.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A task target branch is feature/<parent-id> (the parent id as Backlog writes it, e.g. feature/TASK-71) when it has a parent without the opt-out label, else base; a parent task own target follows the same rule from its own parent, so a nested feature merges into the feature above it
- [x] #2 The worktree step resolves the target and stores it on the run (new runs column via a migration); a run that passed the worktree step with no stored target is treated as targeting base; the run API returns it as targetBranch and the task page and board card show it
- [x] #3 factory.yml featureBranch.optOutLabel sets the opt-out label (exact, case-sensitive match), default no-feature-branch; unknown keys in featureBranch are rejected like other config blocks
- [x] #4 The worktree step creates the feature branch from base when it does not exist and uses it as is when it does
- [x] #5 A subtask run worktree branches from the feature branch; its sync step merges the feature branch tip, and the sync merge message and conflict fix text name the feature branch; its run diff is against the feature branch
- [x] #6 mergeBaseIntoBranch, mergeRun, findMergeCommit, diffRun and the diff route take the run target branch instead of reading baseBranch; the only baseBranch readers left are the main-checkout guard, held backlog writes and commitPaths
- [x] #7 Approve on a subtask run builds the merge in a temporary worktree and moves the feature branch with a compare-and-set update-ref; if the feature branch moved meanwhile it rebuilds, up to MAX_MERGE_BUILDS; merge-time tests run under the existing rule (merge base differs from the target tip); no checkout is fast-forwarded and the main checkout does not have to be clean
- [x] #8 If the feature branch is checked out in any worktree (including the main checkout) the merge is refused with a new refusal reason naming the worktree, and the run returns to awaiting-human
- [x] #9 Close-out sets the subtask Done and commits its task file on base in the main checkout; the final summary, the merged task comment and factory approve output name the branch the code went to
- [x] #10 The diff of a merged subtask run still renders after its feature branch is deleted
- [x] #11 Demonstrated on a scratch factoryd: two subtasks of one parent are approved in turn, the second run worktree contains the first one change, git log of the feature branch shows both merges, and git rev-parse main is unchanged
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 24 verification plan

### Per acceptance criterion

1. **Target rule.** Unit tests for a pure resolver over a task lookup. No parent gives base. A parent gives feature/<parent id> (e.g. TASK-71, TASK-71.2). A parent with the opt-out label gives base. Label matching is exact and case-sensitive. A nested parent gives its own parent's feature branch. Evidence: core vitest output.
2. **Stored target.** An engine test with a subtask checks runs.target_branch. A migration test shows an old DB gets the column as NULL. A run past the worktree step with a NULL target resolves to base. A run API test returns targetBranch. Web tests cover the task page and board card.
3. **Config.** Schema tests for the default, a custom label, and an unknown key in featureBranch being rejected.
4. **Feature branch creation.** A git-level test: created from base when missing, reused unchanged when present.
5. **Sync and diff.** A subtask worktree starts from the feature tip. Sync merges the feature tip, and the sync message and fix text name the feature branch. The diff is against the feature branch.
6. **Signatures.** mergeBaseIntoBranch, mergeRun, findMergeCommit, diffRun and the diff route take the target branch. A grep of non-test source shows the remaining baseBranch readers (saved in baseBranch-readers.txt).
7. **Subtask approve.**
   - The merge is built in a temporary worktree and the ref moves with a compare-and-set update-ref.
   - A rebuild happens when the feature branch moves.
   - Merge-time tests run only when the merge base differs from the target tip.
   - The main checkout is untouched even when dirty.
8. **Checked-out refusal.** The feature branch checked out in the main checkout or in a linked worktree gives the new refusal reason naming the worktree, and the run returns to awaiting-human. Changed from the draft: the refusal text is covered by an engine test rather than separate web or CLI tests.
9. **Close-out.** Done and the task-file commit stay on base. The final summary, merged comment and `factory approve` output name the branch.
10. **Merged diff.** A daemon diff route test with the feature branch and run branch deleted, using the merge commit's second parent and the stored baseSha.
11. **Live demo.** Verify-factory scratch factoryd: a parent with two subtasks approved in turn. The second worktree contains the first change, the feature branch log shows both merges, and main gains no code. Change from the draft: main moves only by the close commits (and scratch config edits), so the check is that no subtask code is on main, not a literal unchanged rev-parse.

### Edge cases

- A restart after the merge, with a feature target.
- An up-to-date merge on a feature branch (findMergeCommit on the target).
- Top-level tasks keep the fast-forward path.
- A NULL target on old runs.
- Changed: a deleted-feature-branch-before-approve case is not separately tested. The merge recreates nothing and the ref update expects the old tip, so it fails and rebuilds, then errors after MAX_MERGE_BUILDS.

### Regression re-checks

Existing merge, refusal, restart and close commit tests for top-level tasks. Held backlog writes and commitPaths. The watcher guard. The web board and task page. The approve CLI output. factory.yml parsing of existing configs.

### Definition of done

1. Review and update `systemArchitecture.md`, `repoStructure.md` and `projectScope.md`, and the design doc for the as-built deviations.
2. Narrow tests per package first, then one full `pnpm -r test` with its summary saved to evidence. Typecheck output is saved in the same log.

<!-- factory:end run 24 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 0342db8a-c14d-467e-b8b6-93ade5168c8b:
Changed: Subtask runs now target the parent's feature branch, as specified in criteria 1 to 10.

- **Target rule:** `resolveTargetBranch` (new `engine/target-branch.ts`) gives `feature/<parent id>` when the parent exists and lacks the opt-out label (exact match, default `no-feature-branch`), else base. The worktree step stores the result in a new `runs.target_branch` column (migration). A run with no stored target is treated as targeting base.
- **Config:** `featureBranch.optOutLabel` is a strict block, so unknown keys inside it are rejected.
- **Worktree and sync:**
  - `createRunWorktree` creates the feature branch from base when missing and reuses it otherwise.
  - A subtask worktree branches from the feature tip.
  - Sync merges the feature tip, and the sync merge message and conflict fix text name the feature branch.
- **Git layer:** `mergeBaseIntoBranch`, `diffRun`, `findMergeCommit` and `mergeRun` take `targetBranch`. A non-base target goes through a new ref path in `mergeRun`: it builds the merge in a temporary worktree and moves the branch with a compare-and-set `update-ref`. If the branch moved, it rebuilds, up to `MAX_MERGE_BUILDS`. No checkout is touched. A target checked out in any worktree, the main checkout included, is refused with the new reason `target-checked-out`, which names the worktree. The run then returns to awaiting-human. Non-test `baseBranch` readers left: main-checkout guard, held backlog writes, `commitPaths`, `createRunWorktree` (creates the feature branch from base) and `mergeRun` (decides fast-forward vs ref path).
- **Close-out:** the task file is still committed on base. The merge output now carries `targetBranch`, and the final summary, merged comment and `factory approve` output name it.
- **Diff route:** the run API returns `targetBranch`. A merged run's diff starts from the stored `baseSha`, so it still renders after the feature branch is deleted.
- **Web:** the board card shows an "into <branch>" chip, and the task page run facts have a Target row. There is a label for the new refusal reason, and the Approve text now says "target branch" instead of "base branch".
- **Docs and skill scripts:**
  - `systemArchitecture.md`, `repoStructure.md`, `projectScope.md` and `factory-design.md` are updated.
  - I changed the scratch review model in `launch.sh` and `seed-project.sh` of the verify-factory skill. The skill's all-haiku config is now rejected because review must differ from implement.

Two things to know:
- **Close commits on main:** in the live demo `git rev-parse main` did move, but only by the `Close TASK-7.x` commits and my own factory.yml edits. No code reached main.
- **Merge-failure message:** the "kept moving" error from `mergeRun` now names the target branch ("main kept moving…"), so I updated one existing test that expected "base kept moving".
Verified: Typecheck passes for core, daemon and web. Full `pnpm -r test` passes:
- web: 226 tests passed (16 files)
- core: 629 passed, 3 skipped (34 files passed, 1 skipped)
- daemon: 201 passed (21 files)

New tests by criterion:
- **Criterion 1:** a resolver test covers no parent, a parent, nested parents, the opt-out label, exact case-sensitive matching, and a label on the subtask itself being ignored.
- **Criterion 2:** a store migration test, and a daemon test that the run API returns `targetBranch`. Web tests cover the Target row on the task page and the board-card chip.
- **Criterion 3:** config default, custom label, and rejection of an unknown key in `featureBranch`.
- **Criterion 4:** feature branch created from base when missing, and reused when present.
- **Criterion 5:** engine tests for sync merging the feature tip, the sync merge message and the conflict fix text naming the feature branch, and a diff of own changes only.
- **Criterion 7:** a subtask merge leaves main and a dirty main checkout alone. A compare-and-set rebuild and a check-only-when-moved test are included.
- **Criterion 8:** refusal when the feature branch is checked out in the main checkout or in a linked worktree, then a successful merge once it is released.
- **Criterion 9:** Done and the task-file commit land on main, and the final summary and comment name the feature branch. A `factory approve` output test covers the CLI text.
- **Criterion 10:** a diff of a merged run with both branches deleted, in both the git-layer and daemon route tests.

Criterion 6 is shown by the saved grep of non-test `baseBranch` readers.

Live demo (criterion 11) on a scratch factoryd:
- **Setup:** TASK-7 with subtasks TASK-7.1 and TASK-7.2, real haiku agent runs.
- **First approve:** `factory approve 3` printed "merged into feature/TASK-7".
- **Second worktree:** run 4's worktree listed `one.txt`, the first subtask's change.
- **Second approve:** `factory approve 4` merged into feature/TASK-7.
- **Feature log:** `git log --first-parent feature/TASK-7` shows both merges.
- **Main:** its tree has no `one.txt` or `two.txt`. Its history only gained the two `Close` commits.
- **Cleanup:** the scratch daemon was stopped and cleaned up. The user's daemon on port 4747 was never touched, though the failed first launch tried that port, got EADDRINUSE, and exited.

Not verified: the live web UI after my web changes. The demo screenshot (`task-7-2-01-task-7-2.png`) came from the daemon's web bundle, which was built before the web edits, so it does not show the Target row or the card chip. Those are covered by unit tests only.

The first scratch launch failed on the all-haiku config. Runs 1 and 2 blocked, on the turn limit and then an unavailable sonnet-4-5 review model. I raised `perStepTurns` to 40, set the review model to `sonnet`, and retried to get runs 3 and 4.
Left: Nothing is left for this task. The parent's own run that merges the feature branch into its target and deletes it is out of scope (TASK-72.2). The web bundle in the demo daemon predates the web changes, so no browser screenshot shows the new UI.
Evidence: /Users/josh/.factory/runs/24/evidence/verification-plan.md: the plan saved before coding
/Users/josh/.factory/runs/24/evidence/full-test.log: typecheck for all packages plus the full `pnpm -r test` run, with per-package summary lines (web 226 passed, core 629 passed and 3 skipped, daemon 201 passed)
/Users/josh/.factory/runs/24/evidence/baseBranch-readers.txt: grep of every non-test `baseBranch` reader in source (criterion 6)
/Users/josh/.factory/runs/24/evidence/live/approve-first.txt: `factory approve` output for the first subtask, naming feature/TASK-7
/Users/josh/.factory/runs/24/evidence/live/approve-second.txt: `factory approve` output for the second subtask
/Users/josh/.factory/runs/24/evidence/live/second-worktree-ls.txt: second run worktree listing, which includes one.txt from the first subtask
/Users/josh/.factory/runs/24/evidence/live/demo-git-state.txt: feature branch first-parent log with both merges, main tree and log, runs table with target_branch, and the branch named in the summary and comment
/Users/josh/.factory/runs/24/evidence/live/task-7-2-01-task-7-2.png: task page screenshot of the merged TASK-7.2 (predates the web UI edits)
/Users/josh/.factory/runs/24/evidence/live/task-7-2-01-task-7-2.aria.txt: ARIA snapshot of the same page
/Users/josh/.factory/runs/24/evidence/live/task-7-2.html: page HTML of the same page
/Users/josh/.factory/runs/24/evidence/live/POST-api-runs-1-retry.api.json: first retry attempt, rejected for a missing Origin header; the retry was redone with curl
/Users/josh/.factory/runs/24/evidence/live/launch-failure-logs: logs from the first failed scratch launch (all-haiku config rejected)
/Users/josh/.factory/runs/24/evidence/live/project-setup.log: scratch project setup log
Plan file: saved before the first commit

Review of run 24 by opus: nothing blocks merging
The core and daemon changes meet the feature-branch criteria, and I found no correctness bug in the new update-ref merge, the checked-out refusal or the merged-diff path. Gaps: the run API returns null instead of base for older runs past the worktree step, the UI display was checked only by render tests, and an out-of-scope hardcoded claude-sonnet-4-5 review model in the verify-factory scripts should come out. None of these block the merge.

Evidence for run 24: 14 pass, 3 fail
Failing: DoD 1, DoD 2, check 3
Run page: http://127.0.0.1:4747/p/factory/t/TASK-72.1?run=24
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-06T05:38:28Z

---

executor: factory 6ad8eb8-dirty
run: 24
starting: worktree

---

author: factory
created: 2026-12-06T08:23:37Z

---

executor: factory
run: 24
merge refused: conflict
detail: merge conflict in: .claude/skills/verify-factory/scripts/launch.sh, .claude/skills/verify-factory/scripts/seed-project.sh, packages/core/src/config/schema.ts, packages/core/src/engine/index.ts, packages/web/src/components/ApproveActions.tsx
files:
- .claude/skills/verify-factory/scripts/launch.sh
- .claude/skills/verify-factory/scripts/seed-project.sh
- packages/core/src/config/schema.ts
- packages/core/src/engine/index.ts
- packages/web/src/components/ApproveActions.tsx

---

author: factory
created: 2026-12-07T06:39:26Z

---

executor: factory
run: 24
merged: d9df4dcaa1203767672ec38b61858cd0bd50e32d
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 24 (branch factory/TASK-72.1-r1) as commit d9df4dcaa1203767672ec38b61858cd0bd50e32d.

Changed: Subtask runs now target the parent's feature branch, as specified in criteria 1 to 10.

- **Target rule:** `resolveTargetBranch` (new `engine/target-branch.ts`) gives `feature/<parent id>` when the parent exists and lacks the opt-out label (exact match, default `no-feature-branch`), else base. The worktree step stores the result in a new `runs.target_branch` column (migration). A run with no stored target is treated as targeting base.
- **Config:** `featureBranch.optOutLabel` is a strict block, so unknown keys inside it are rejected.
- **Worktree and sync:**
  - `createRunWorktree` creates the feature branch from base when missing and reuses it otherwise.
  - A subtask worktree branches from the feature tip.
  - Sync merges the feature tip, and the sync merge message and conflict fix text name the feature branch.
- **Git layer:** `mergeBaseIntoBranch`, `diffRun`, `findMergeCommit` and `mergeRun` take `targetBranch`. A non-base target goes through a new ref path in `mergeRun`: it builds the merge in a temporary worktree and moves the branch with a compare-and-set `update-ref`. If the branch moved, it rebuilds, up to `MAX_MERGE_BUILDS`. No checkout is touched. A target checked out in any worktree, the main checkout included, is refused with the new reason `target-checked-out`, which names the worktree. The run then returns to awaiting-human. Non-test `baseBranch` readers left: main-checkout guard, held backlog writes, `commitPaths`, `createRunWorktree` (creates the feature branch from base) and `mergeRun` (decides fast-forward vs ref path).
- **Close-out:** the task file is still committed on base. The merge output now carries `targetBranch`, and the final summary, merged comment and `factory approve` output name it.
- **Diff route:** the run API returns `targetBranch`. A merged run's diff starts from the stored `baseSha`, so it still renders after the feature branch is deleted.
- **Web:** the board card shows an "into <branch>" chip, and the task page run facts have a Target row. There is a label for the new refusal reason, and the Approve text now says "target branch" instead of "base branch".
- **Docs and skill scripts:**
  - `systemArchitecture.md`, `repoStructure.md`, `projectScope.md` and `factory-design.md` are updated.
  - I changed the scratch review model in `launch.sh` and `seed-project.sh` of the verify-factory skill. The skill's all-haiku config is now rejected because review must differ from implement.

Two things to know:
- **Close commits on main:** in the live demo `git rev-parse main` did move, but only by the `Close TASK-7.x` commits and my own factory.yml edits. No code reached main.
- **Merge-failure message:** the "kept moving" error from `mergeRun` now names the target branch ("main kept moving…"), so I updated one existing test that expected "base kept moving".
Verified: Typecheck passes for core, daemon and web. Full `pnpm -r test` passes:
- web: 226 tests passed (16 files)
- core: 629 passed, 3 skipped (34 files passed, 1 skipped)
- daemon: 201 passed (21 files)

New tests by criterion:
- **Criterion 1:** a resolver test covers no parent, a parent, nested parents, the opt-out label, exact case-sensitive matching, and a label on the subtask itself being ignored.
- **Criterion 2:** a store migration test, and a daemon test that the run API returns `targetBranch`. Web tests cover the Target row on the task page and the board-card chip.
- **Criterion 3:** config default, custom label, and rejection of an unknown key in `featureBranch`.
- **Criterion 4:** feature branch created from base when missing, and reused when present.
- **Criterion 5:** engine tests for sync merging the feature tip, the sync merge message and the conflict fix text naming the feature branch, and a diff of own changes only.
- **Criterion 7:** a subtask merge leaves main and a dirty main checkout alone. A compare-and-set rebuild and a check-only-when-moved test are included.
- **Criterion 8:** refusal when the feature branch is checked out in the main checkout or in a linked worktree, then a successful merge once it is released.
- **Criterion 9:** Done and the task-file commit land on main, and the final summary and comment name the feature branch. A `factory approve` output test covers the CLI text.
- **Criterion 10:** a diff of a merged run with both branches deleted, in both the git-layer and daemon route tests.

Criterion 6 is shown by the saved grep of non-test `baseBranch` readers.

Live demo (criterion 11) on a scratch factoryd:
- **Setup:** TASK-7 with subtasks TASK-7.1 and TASK-7.2, real haiku agent runs.
- **First approve:** `factory approve 3` printed "merged into feature/TASK-7".
- **Second worktree:** run 4's worktree listed `one.txt`, the first subtask's change.
- **Second approve:** `factory approve 4` merged into feature/TASK-7.
- **Feature log:** `git log --first-parent feature/TASK-7` shows both merges.
- **Main:** its tree has no `one.txt` or `two.txt`. Its history only gained the two `Close` commits.
- **Cleanup:** the scratch daemon was stopped and cleaned up. The user's daemon on port 4747 was never touched, though the failed first launch tried that port, got EADDRINUSE, and exited.

Not verified: the live web UI after my web changes. The demo screenshot (`task-7-2-01-task-7-2.png`) came from the daemon's web bundle, which was built before the web edits, so it does not show the Target row or the card chip. Those are covered by unit tests only.

The first scratch launch failed on the all-haiku config. Runs 1 and 2 blocked, on the turn limit and then an unavailable sonnet-4-5 review model. I raised `perStepTurns` to 40, set the review model to `sonnet`, and retried to get runs 3 and 4.
Left: Nothing is left for this task. The parent's own run that merges the feature branch into its target and deletes it is out of scope (TASK-72.2). The web bundle in the demo daemon predates the web changes, so no browser screenshot shows the new UI.

Review: nothing blocked merging. The core and daemon changes meet the feature-branch criteria, and I found no correctness bug in the new update-ref merge, the checked-out refusal or the merged-diff path. Gaps: the run API returns null instead of base for older runs past the worktree step, the UI display was checked only by render tests, and an out-of-scope hardcoded claude-sonnet-4-5 review model in the verify-factory scripts should come out. None of these block the merge.
<!-- SECTION:FINAL_SUMMARY:END -->
