---
id: TASK-72
title: Feature branches for subtasks of a parent task
status: Done
assignee:
  - '@factory'
created_date: '2026-12-06T05:14:48Z'
updated_date: '2026-12-09T14:49:19Z'
labels:
  - engine
  - web
  - no-feature-branch
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 67000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-2 (2026-12-05): subtasks of a parent build on each other on feature/<parent-id> and reach main only through the parent run, so the running factoryd never picks up unfinished feature work. Today every run branches from and merges into baseBranch; TASK-71.1 had to be merged by hand into a feature branch and TASK-71.2 to TASK-71.4 cannot be handed to factory until this exists. This parent carries the no-feature-branch label so its own subtasks run against main while the feature is being built.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 All subtasks are done
- [x] #2 After TASK-72.1 is merged and factoryd is restarted on that build, TASK-71.2 runs on feature/TASK-71 with TASK-71.1 code present
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 41 verification plan

### Acceptance criteria
1. All subtasks done: check the status of TASK-72.1 and TASK-72.2 with the backlog CLI, and confirm each subtask's merge commit is in main's history.
2. TASK-71.2 ran on feature/TASK-71 with TASK-71.1 code present: show the first-parent merges on `feature/TASK-71`, show that the 71.1 merge is an ancestor of the 71.2 merge, and check the state database run row's target branch.

### Definition of done
1. Compare systemArchitecture.md and repoStructure.md with the feature branch code. Update them only if they are wrong, otherwise record why not.
2. Compare the Feature branches section of factory-design.md with the code in the same way.
3. Run the narrow core tests, then the full `pnpm -r test` once, plus the typecheck. Quote the summary line.

### Edge cases
Re-check by reading the tests: the opt-out label, a parent whose subtasks are all archived, a checked-out feature branch, a missing feature branch, and a restart after the feature merge.

### Regressions
Tasks without a parent still target base: covered by the target-branch and merge tests and the full suites.

### Changes from the saved plan
I ran the narrow tests on target-branch, merge, scheduling and git, and did not run the engine or feature-merge test files separately. The full suite covers them. The edge cases were not re-read separately in the tests; the full suite passing is the evidence for them.

<!-- factory:end run 41 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Rollout order (2026-12-05):
1. Hand TASK-72.1 to factory. TASK-72 carries no-feature-branch, so its subtasks run on main.
2. After TASK-72.1 merges, restart factoryd on the new build (factory restart) before handing over any TASK-71 subtask. A run queued by the old build for a subtask would run on main.
3. Keep TASK-71 itself out of Up Next until TASK-72.2 is merged and factoryd restarted again; before that the daemon has no wait-for-subtasks rule and would run it as an ordinary task.
4. Keep the main checkout on main throughout. Do not check out feature/TASK-71 there: factory pauses runs and holds backlog writes while the main checkout is off base, and TASK-72.1 refuses merges into a checked-out feature branch.

2026-12-05 (user): once TASK-72 is done, and before TASK-71.2 is handed to factory, merge main into feature/TASK-71 once by hand in a temporary worktree so the TASK-71 subtasks start from current main.

Session e9cea83b-70df-4d08-a2f1-45ee3db5e4b7:
Changed: No code or docs changed in this run. Both subtasks (TASK-72.1, TASK-72.2) were already merged, and they already updated systemArchitecture.md, repoStructure.md and the Feature branches section of factory-design.md. I read those sections against engine/target-branch.ts, engine/feature-merge.ts and git/sync.ts, and found no deviation, so no update was needed. Nothing was committed.
Verified: AC1: `backlog task 72.1` and `72.2` both show Done. AC2: `feature/TASK-71` has first-parent merges of 71.1, 71.2, 71.3 and 71.4. The 71.1 merge (6c15cbe) is an ancestor of the 71.2 merge (72b961b), whose first parent is 6c15cbe. The state database run row for TASK-71.2 has target_branch feature/TASK-71. The TASK-71.1 and TASK-72.1 runs have an empty target_branch, since they predate the column; TASK-71.1 was merged by hand into the feature branch. DoD 1 and 2: no update needed, as described under changed. DoD 3: narrow core tests (target-branch, merge, scheduling, git) passed, 122 of 122. `pnpm -r typecheck` passed in all 3 packages. The full `pnpm -r test` passed. Per-package summary lines: web 248 passed; core 704 passed, 3 skipped, in 37 files with 1 skipped; daemon 227 passed. No background processes were left running. I did not run a live scratch factoryd, which is left to the verify step.
Left: Nothing in code. The rollout note in the task says to merge main into feature/TASK-71 by hand in a temporary worktree before the TASK-71 parent run, and to keep TASK-71 out of Up Next until TASK-72.2 is live. I did not check either of those.
Evidence: verification-plan.md: the plan saved before any checks
acceptance-criteria.log: subtask statuses, feature/TASK-71 merge history, the ancestor check and the run row with target_branch feature/TASK-71
tests-narrow.log: the narrow core tests, 5 files and 122 tests passed
typecheck.log: `pnpm -r typecheck` passed in all 3 packages
tests-full.log: the full `pnpm -r test` run with all 3 packages passing
Plan file: saved (no commits to compare)

Review of run 41 by opus: nothing blocks merging
Nothing blocks the merge. The diff is empty because TASK-72.1 and TASK-72.2 were already merged into main; their code (target-branch.ts, feature-merge.ts) and the memory and design doc updates are present. The acceptance criteria evidence (feature/TASK-71 history, run 34 target_branch) and the passing pnpm -r test run come from the verify step and I could not rerun them; nobody has confirmed the test summary line is in the task notes.

Evidence for run 41: 6 pass, 1 fail
Failing: check 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-72?run=41
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-09T03:47:13Z

---

executor: factory 902bef6-dirty
run: 41
starting: worktree

---

author: factory
created: 2026-12-09T14:49:19Z

---

executor: factory
run: 41
merged: 902bef64f3c243c1b02b00df39ffd395380bb103
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 41 (branch factory/TASK-72-r1) into main as commit 902bef64f3c243c1b02b00df39ffd395380bb103.

Changed: No code or docs changed in this run. Both subtasks (TASK-72.1, TASK-72.2) were already merged, and they already updated systemArchitecture.md, repoStructure.md and the Feature branches section of factory-design.md. I read those sections against engine/target-branch.ts, engine/feature-merge.ts and git/sync.ts, and found no deviation, so no update was needed. Nothing was committed.
Verified: AC1: `backlog task 72.1` and `72.2` both show Done. AC2: `feature/TASK-71` has first-parent merges of 71.1, 71.2, 71.3 and 71.4. The 71.1 merge (6c15cbe) is an ancestor of the 71.2 merge (72b961b), whose first parent is 6c15cbe. The state database run row for TASK-71.2 has target_branch feature/TASK-71. The TASK-71.1 and TASK-72.1 runs have an empty target_branch, since they predate the column; TASK-71.1 was merged by hand into the feature branch. DoD 1 and 2: no update needed, as described under changed. DoD 3: narrow core tests (target-branch, merge, scheduling, git) passed, 122 of 122. `pnpm -r typecheck` passed in all 3 packages. The full `pnpm -r test` passed. Per-package summary lines: web 248 passed; core 704 passed, 3 skipped, in 37 files with 1 skipped; daemon 227 passed. No background processes were left running. I did not run a live scratch factoryd, which is left to the verify step.
Left: Nothing in code. The rollout note in the task says to merge main into feature/TASK-71 by hand in a temporary worktree before the TASK-71 parent run, and to keep TASK-71 out of Up Next until TASK-72.2 is live. I did not check either of those.

Review: nothing blocked merging. Nothing blocks the merge. The diff is empty because TASK-72.1 and TASK-72.2 were already merged into main; their code (target-branch.ts, feature-merge.ts) and the memory and design doc updates are present. The acceptance criteria evidence (feature/TASK-71 history, run 34 target_branch) and the passing pnpm -r test run come from the verify step and I could not rerun them; nobody has confirmed the test summary line is in the task notes.
<!-- SECTION:FINAL_SUMMARY:END -->
