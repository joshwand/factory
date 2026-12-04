---
id: TASK-30
title: Keep run branches current with base
status: Done
assignee:
  - '@factory'
created_date: '2026-11-28T06:41:37Z'
updated_date: '2026-12-04T04:41:36Z'
labels:
  - m2
  - git
  - engine
dependencies:
  - TASK-13
  - TASK-6
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verification and review run on the run branch as it was when the agent forked it. If base moved in the meantime, the result that will be merged is unverified, and a conflict needs the agent to see conflict markers in its worktree (design section 6, sync step).

Scope decisions (Josh, 2026-12-03):
- Sync merges the current base into the run branch in the run worktree (a merge commit, no rebase), so the agent's commits stay as they are and a conflict leaves normal conflict markers.
- No verify and review rerun at approve. TASK-64's merge step already runs setup and verify.tests on the merged result when base moved after the branch's last sync; that stays the approve-time check. Remove the approve-time rerun from the design doc's merge bullet.
- Fix rounds started by a sync conflict do not count against review.maxFixRounds.
- Built by a factory run (assigned to @factory), approved through the TASK-64 Approve button.

Background: TASK-62 gives rounds and startRound; TASK-13 gives the fix step, whose input is {text, source} (sources review and human today); TASK-64's mergeRun decides whether base moved from the branch's merge base with base.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Before each verify (after implement and after each fix) a sync step merges the current base branch into the run branch in the run worktree with a merge commit; when the sync brought in changes it reruns the project's setup commands; when base has not moved it changes nothing
- [x] #2 The sync is a recorded step (role sync) in the run's current round and appears in the factoryd transition log and the web app's steps; a factoryd restart during or after a sync makes no second merge commit and does not repeat a finished sync
- [x] #3 A conflict leaves the conflict markers in the worktree and starts a fix round with a new fix source conflict, whose prompt lists the conflicted files and tells the agent to resolve them and commit the merge; the round then runs sync, verify, review and evidence and the run returns to the human
- [x] #4 Conflict fix rounds do not count against review.maxFixRounds; if the fix ends with the merge still unresolved (conflict markers or unmerged paths remain, or no merge commit), the run blocks with the conflicted files in the reason
- [x] #5 The run diff in the web app and the evidence bundle show the run's own changes, not the base changes a sync brought in
- [x] #6 Approve (TASK-64) runs no merge-time tests for a branch synced to the current base tip, and still runs them when base moved after the last sync
- [x] #7 Fake-runner tests against temporary repos cover a clean sync, a no-op sync, a sync that reruns setup, a conflict resolved by the fix step, a fix that leaves the conflict unresolved, a restart during the sync, and the diff after a sync
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 20 verification plan

### Approach
Add a `sync` step (role and run state `sync`) between implement/fix and verify. It merges the current base tip into the run branch in the worktree with `git merge --no-ff`, reruns the configured setup commands when the merge brought changes, and moves the run's `baseSha` to the base tip it merged. Every existing diff consumer (verify prompt, review prompt, evidence capture, backlog-untouched check, web diff API) then shows only the run's own changes. A conflict ends the step with output `conflict` and starts a fix round with source `conflict`, which is not counted by the automatic-round counter. After that fix the next sync checks the merge is resolved, otherwise it blocks naming the files. Tests use the fake runner plus temporary git repos in core's engine tests, with unit tests for the git helpers and the fix prompt.

### Acceptance criteria
1. Clean sync, no-op sync, setup rerun: engine tests with a temp repo where base gets a commit after the worktree is created. Assert a merge commit with two parents on the run branch, the base file present in the worktree, the setup marker written only when the merge brought changes, and HEAD unchanged when base has not moved.
2. Recorded step: assert a `sync` step row in the current round and `step started`/`step ended` transition-log lines with step sync. Check that the web app needs no role mapping (grep of web and daemon for role literals). Restart: seed an interrupted sync step after the merge commit exists, run a second engine, and assert exactly one merge commit and that setup reran. Also assert that a done sync step is not repeated.
3. Conflict: base and branch edit the same file. Assert the conflict markers are present in the worktree when the fix runner is called, a round started with fix source `conflict`, and the fix prompt lists the conflicted files and tells the agent to resolve and commit. Then sync, verify, review and evidence run in the round and the run ends awaiting-human.
4. Not counted: a conflict round still happens and a later blocking review still gets its automatic round with `maxFixRounds` 1 (and the conflict round runs with 0). Unresolved: a fake fix leaves the merge in progress, commits the markers, or aborts the merge; assert the run is blocked and the reason lists the files.
5. Diff: after a sync, `diffRun` with the run's updated baseSha, the verify prompt diff and the evidence diffstat contain only the run's files, not base's files.
6. Approve: a `mergeRun` test where a branch synced to the current base tip gets no check call, and base moved after the sync does call `checkMerged`.
7. Each case in the criterion 7 list gets a named test.

### Definition of done
1. Read `basicTruths/systemArchitecture.md` and `repoStructure.md` after the change; update them for the sync behavior and the new files.
2. Update `factory-design.md`: the sync bullet, the approve-time rerun removed from the merge bullet, and the rounds and fix bullet mentions.
3. Run the narrow tests (engine, git, fix) first, then `pnpm -r test` once at the end, plus `pnpm -r typecheck`; save the output.

### Edge cases
- Base unchanged; base moved but the branch has no commits of its own; dirty tracked edits that block git merge (throws with git's message and blocks the run); a fix that aborts the merge or commits markers; a restart between the recorded conflict and the round start.
- Changed from the original plan: added three cases. They are a stale `baseSha` repair when an attempt died after the merge, a restart where a finished sync is not repeated, and a restart with a recorded conflict whose round never started. Also added a base commit touching the backlog folder, to check the backlog-edit check is not tripped.
- Changed: the restart-during-sync test keeps its setup log outside the worktree. The seeded interruption comes after verify took its baseline, and a rerun of setup writing inside the worktree would trip the verify worktree guard. That is a test artefact, since a real interrupted sync happens before verify.
- Dropped from the original plan: the explicit "setup command failing after a sync blocks the run" case, and "base moves again during a conflict fix".

### Regression checks
- Existing fix-loop, rounds, evidence, merge and approve tests, plus the web and daemon suites, run in the final `pnpm -r test`. Existing step-list expectations were updated to include `sync`.

### Evidence
Logs for the typecheck, the narrow tests and the full `pnpm -r test` run, saved in the evidence folder.

<!-- factory:end run 20 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 5b0e3629-501f-4747-a806-d89b01c83ae7:
Changed: Added a `sync` step before every verify (after implement and after each fix). It merges the current base branch into the run branch in the run worktree with `git merge --no-ff`, so the agent's commits stay as they are and no rebase happens.
- **When base has not moved:** the step changes nothing. It is still recorded as a done step, so every run now shows a sync row.
- **When the merge brought changes:** the step reruns the project's setup commands, with logs under `prepare/sync-round-N/`.
- **Diff base:** the step moves the run's `baseSha` to the base tip it merged. The verify and review diffs, the evidence capture, the backlog-edit check and the web diff API then show only the run's own changes.
- **Conflict handling:** a conflict leaves the markers in the worktree and starts a fix round with the new source `conflict`. The prompt lists the conflicted files and tells the agent to resolve them and commit the merge. That round runs fix, sync, verify, review, evidence. Conflict rounds do not count against `review.maxFixRounds` and run even when it is 0.
- **Unresolved conflicts:** the sync after such a fix blocks the run, naming the conflicted files, in any of these cases: the merge is still in progress, paths are unmerged, the merge was aborted or not committed, or markers remain.
- **Restart safety:** a finished sync is not repeated, and an interrupted attempt makes no second merge commit. A sync that died after the merge repairs `baseSha` and reruns setup. A recorded conflict whose fix round never started gets that round started on restart.
- **Approve:** no code change was needed. A branch synced to the current base tip has its merge base equal to the tip, so `mergeRun` (TASK-64) runs no merge-time tests. A base that moved after the last sync still gets them.
- **New code:** `git/sync.ts` and `engine/sync.ts`; `RunEngine.sync` and `doSync` in `engine.ts`; a `sync` run state and step role, a `conflict` fix source, and a `run.syncMerged` event in `constants.ts`; the conflict prompt in `fix.ts`.
- **Docs (definition of done 1 and 2):** `systemArchitecture.md` and `repoStructure.md` now describe sync. `factory-design.md` has the sync bullet rewritten, the approve-time rerun removed from the merge bullet, and the rounds and fix bullets reconciled.
- **Existing tests:** I updated 8 expected step and state lists in `engine.test.ts` to include `sync`.
Verified: Typecheck (`pnpm -r typecheck`) passes. The full `pnpm -r test` run passes once at the end:
- web: 15 files, 224 tests
- core: 33 files passed and 1 skipped; 605 tests passed and 3 skipped
- daemon: 21 files, 199 tests

New tests, each run against temporary git repos with the fake runner. Narrow run: 220 tests across `sync.test.ts`, `fix.test.ts` and `engine.test.ts`, all passing.
- A clean sync: merge commit with two parents, setup rerun, diff showing only the run's own file, and no backlog-revert event.
- A no-op sync: HEAD unchanged, setup not rerun, a recorded step in the transition log.
- A conflict resolved by the fix step: markers present when the fix runs, then a blocking review in round 2 still gets its automatic fix round with `maxFixRounds` 1, which shows conflict rounds are not counted.
- Three ways a fix can leave the conflict unresolved: merge left in progress, markers committed, merge aborted. Each blocks the run with the files in the reason.
- Restart cases: a finished sync is not repeated, a sync interrupted after the merge makes no second merge commit, and a recorded conflict whose round never started gets that round started again.
- `mergeRun` runs no check for a synced branch and still runs it when base moved after the sync.

Not verified: I did not drive the real web app or a real factoryd, so the web diff (AC5) is covered through `diffRun` and the verify prompt, not a screenshot. I also did not run a live-agent conflict.
Left: Nothing required. Two limits:
- If base moves again during a conflict fix, the next sync can start another conflict round, so rounds are unbounded in principle.
- The task notes still need the full-test summary line pasted by Factory (definition of done 3); it is `core 605 passed | 3 skipped, daemon 199 passed, web 224 passed`.
Evidence: verification-plan.md: the plan saved before any code was written.
typecheck.log: `pnpm -r typecheck` for core, daemon and web, all passing.
narrow-sync-tests.log: verbose results of the sync engine tests, `git/sync.test.ts` and `fix.test.ts`, 220 tests passing across those three files.
full-test.log: the full `pnpm -r test` run. web 224 passed; core 605 passed and 3 skipped; daemon 199 passed.
Plan file: saved before the first commit

Review of run 20 by opus: nothing blocks merging
The sync step meets all seven acceptance criteria with real-git fake-runner tests, and the memory and design docs are updated. The remaining issues are minor and none blocks the merge: a backlog-check docstring that no longer matches how the engine calls it (with a misleading revert if an agent aborts a merge after base changed backlog files), git grep errors swallowed in the conflict-marker check, and an empty file list in one restart case. Setup failure after a sync, the approve path through approveRun and the web view are untested.

Evidence for run 20: 10 pass, 3 fail
Failing: DoD 1, DoD 2, check 3
Run page: http://127.0.0.1:4747/p/factory/t/TASK-30?run=20
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-04T02:39:05Z

---

executor: factory 6ad8eb8-dirty
run: 20
starting: worktree

---

author: factory
created: 2026-12-04T04:41:36Z

---

executor: factory
run: 20
merged: 145932375d3d3853d0633d03c51152f622489202
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 20 (branch factory/TASK-30-r1) as commit 145932375d3d3853d0633d03c51152f622489202.

Changed: Added a `sync` step before every verify (after implement and after each fix). It merges the current base branch into the run branch in the run worktree with `git merge --no-ff`, so the agent's commits stay as they are and no rebase happens.
- **When base has not moved:** the step changes nothing. It is still recorded as a done step, so every run now shows a sync row.
- **When the merge brought changes:** the step reruns the project's setup commands, with logs under `prepare/sync-round-N/`.
- **Diff base:** the step moves the run's `baseSha` to the base tip it merged. The verify and review diffs, the evidence capture, the backlog-edit check and the web diff API then show only the run's own changes.
- **Conflict handling:** a conflict leaves the markers in the worktree and starts a fix round with the new source `conflict`. The prompt lists the conflicted files and tells the agent to resolve them and commit the merge. That round runs fix, sync, verify, review, evidence. Conflict rounds do not count against `review.maxFixRounds` and run even when it is 0.
- **Unresolved conflicts:** the sync after such a fix blocks the run, naming the conflicted files, in any of these cases: the merge is still in progress, paths are unmerged, the merge was aborted or not committed, or markers remain.
- **Restart safety:** a finished sync is not repeated, and an interrupted attempt makes no second merge commit. A sync that died after the merge repairs `baseSha` and reruns setup. A recorded conflict whose fix round never started gets that round started on restart.
- **Approve:** no code change was needed. A branch synced to the current base tip has its merge base equal to the tip, so `mergeRun` (TASK-64) runs no merge-time tests. A base that moved after the last sync still gets them.
- **New code:** `git/sync.ts` and `engine/sync.ts`; `RunEngine.sync` and `doSync` in `engine.ts`; a `sync` run state and step role, a `conflict` fix source, and a `run.syncMerged` event in `constants.ts`; the conflict prompt in `fix.ts`.
- **Docs (definition of done 1 and 2):** `systemArchitecture.md` and `repoStructure.md` now describe sync. `factory-design.md` has the sync bullet rewritten, the approve-time rerun removed from the merge bullet, and the rounds and fix bullets reconciled.
- **Existing tests:** I updated 8 expected step and state lists in `engine.test.ts` to include `sync`.
Verified: Typecheck (`pnpm -r typecheck`) passes. The full `pnpm -r test` run passes once at the end:
- web: 15 files, 224 tests
- core: 33 files passed and 1 skipped; 605 tests passed and 3 skipped
- daemon: 21 files, 199 tests

New tests, each run against temporary git repos with the fake runner. Narrow run: 220 tests across `sync.test.ts`, `fix.test.ts` and `engine.test.ts`, all passing.
- A clean sync: merge commit with two parents, setup rerun, diff showing only the run's own file, and no backlog-revert event.
- A no-op sync: HEAD unchanged, setup not rerun, a recorded step in the transition log.
- A conflict resolved by the fix step: markers present when the fix runs, then a blocking review in round 2 still gets its automatic fix round with `maxFixRounds` 1, which shows conflict rounds are not counted.
- Three ways a fix can leave the conflict unresolved: merge left in progress, markers committed, merge aborted. Each blocks the run with the files in the reason.
- Restart cases: a finished sync is not repeated, a sync interrupted after the merge makes no second merge commit, and a recorded conflict whose round never started gets that round started again.
- `mergeRun` runs no check for a synced branch and still runs it when base moved after the sync.

Not verified: I did not drive the real web app or a real factoryd, so the web diff (AC5) is covered through `diffRun` and the verify prompt, not a screenshot. I also did not run a live-agent conflict.
Left: Nothing required. Two limits:
- If base moves again during a conflict fix, the next sync can start another conflict round, so rounds are unbounded in principle.
- The task notes still need the full-test summary line pasted by Factory (definition of done 3); it is `core 605 passed | 3 skipped, daemon 199 passed, web 224 passed`.

Review: nothing blocked merging. The sync step meets all seven acceptance criteria with real-git fake-runner tests, and the memory and design docs are updated. The remaining issues are minor and none blocks the merge: a backlog-check docstring that no longer matches how the engine calls it (with a misleading revert if an agent aborts a merge after base changed backlog files), git grep errors swallowed in the conflict-marker check, and an empty file list in one restart case. Setup failure after a sync, the approve path through approveRun and the web view are untested.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
