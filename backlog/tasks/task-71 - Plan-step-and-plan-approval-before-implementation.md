---
id: TASK-71
title: Plan step and plan approval before implementation
status: Done
assignee:
  - '@factory'
created_date: '2026-12-05T20:44:55Z'
updated_date: '2026-12-09T14:51:02Z'
labels:
  - engine
  - web
dependencies:
  - TASK-72.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 62000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1 (2026-12-03): handing a task to factory (Up Next, assigned @factory) should not go straight to In Progress and implementation. Every run first runs a plan step, presents the plan to the operator as evidence, and waits for approval; approval (from the web app, factory approve, or moving the task to In Progress by hand) claims the task and starts implement, which works from the approved plan in a fresh session. The subtasks split the work by layer: the plan step, approval, the web view, and the implement prompt. Plan revision with comments is part of TASK-31 and TASK-20.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 All subtasks are done
- [x] #2 Demonstrated end to end on a scratch factoryd through the web app: a task moved to Up Next and assigned to @factory is planned, waits with the plan shown on the task page, is approved, moves to In Progress, and is implemented from the approved plan through to review
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-06: TASK-73 added an instruction to the implement, fix and verify prompts telling agents not to leave background commands running (NO_BACKGROUND_INSTRUCTION). The plan prompt on feature/TASK-71 needs the same instruction before TASK-71 merges.

Fix round 2 (merge conflict), session 335337d0-12aa-4a22-b28e-99c466fc7b5c:
Changed: Resolved all 15 merge conflicts from main (TASK-23 concurrency, TASK-59 resume, TASK-72 feature branches) and committed the merge (4003f2e). Both sides kept in the engine, daemon, web and doc files. Specific calls:
- The decisions-table migration (approve-plan kind) is now appended as the last migration, after main's three.
- The web `stateLabel` is merged into one function that takes a state string or a run. It gives the plan-waiting labels and "queued (#N)".
- The verify prompt keeps the approved verification plan and adds main's feature-merge section.
- The duplicate `RUN_STATE` import in api-routes.ts is removed.
- Main's `resume.test.ts` and `concurrency.test.ts` queue helpers now add a done claim step, so those runs skip the new plan step.
- Docs are merged: repoStructure, systemArchitecture, factory-design.
Verified: Ran `pnpm -r build` and `pnpm -r typecheck`: both clean. Ran `pnpm -r test`: web 271 passed, core 761 passed (3 skipped). Daemon failed one test on the first full run: the engine-host test that approves the plan by hand-moving the task to In Progress. It passes alone and the daemon suite passed twice in full on rerun (245/245), so it looks like a timing flake under parallel load, but I did not find a cause. No conflict markers remain in the source or docs. I ran no live scratch factoryd; that is left to the verify step.
Left: Possible flake in the daemon engine-host test "approves the plan when the operator moves the task to the active status by hand". Worth watching in the next verify run.
Evidence: /Users/josh/.factory/runs/39/evidence/round-2/build-typecheck.log: build and typecheck output for all packages, no errors
/Users/josh/.factory/runs/39/evidence/round-2/typecheck.log: typecheck output after the test-helper fixes, no errors
/Users/josh/.factory/runs/39/evidence/round-2/tests.log: full `pnpm -r test` output. It shows core and web passing and the one daemon failure on that run.
/Users/josh/.factory/runs/39/evidence/round-2/daemon-tests-run1.log: daemon suite rerun, 245 passed
/Users/josh/.factory/runs/39/evidence/round-2/daemon-tests-run2.log: daemon suite second rerun, 245 passed

Review of run 39 by opus: blocks merging
The main path works: on a scratch factoryd, a task moved to Up Next is planned, waits for approval, is approved from the web app and is implemented. Two paths skip plan approval, and no test covers either: a retried run approves its own plan because the task is still In Progress from the blocked run, and a feature parent's run now plans and waits even though factory-design.md line 421 says it has no plan step. The test summary line also still has to be pasted into the task notes, as definition of done item 3 asks.

Fix round 3 (review), session 335337d0-12aa-4a22-b28e-99c466fc7b5c:
Changed: Fixed both blocking findings and committed (5e4050d).
1. A retried run no longer approves its own plan. The plan step now appends a `run.planStarted` event recording whether the task was already In Progress when planning began. `parkForPlanApproval` and the watcher's `runsApprovedByHand` both skip a run whose event says the task was already active. That run waits for the web app or `factory approve`. A move to In Progress made while the plan is being made still approves it. One behaviour change: a move made before planning starts now counts as already active. I changed the old test that covered that case so the move happens during planning.
2. A parent's feature merge run now skips the plan step and base-sync and is claimed at once. This matches factory-design.md line 421, so the design doc needed no change.
Also fixed the misplaced doc comment on `abortDecisionComment` and `planAbortedComment` in constants.ts, and added a paragraph on both rules to systemArchitecture.md.
New tests, using `queueUnclaimed` so they go down the trigger's path: a retried run whose task is active parks in `awaiting-plan` with no decision and no claim step, and a feature parent's run has no plan session and no plan step.
Verified: Ran `pnpm -r build` and `pnpm -r typecheck`: no errors. Ran `pnpm -r test`: web 271 passed, core 763 passed (3 skipped), daemon 245 passed.
Left: There is no direct watcher unit test for the skip on a retried run. The engine park path is tested, and the watcher reads the same event. I did not touch the other review points: the `AWAITING_PLAN_RUN_STATE` duplicate in evaluate.ts, the awaiting-plan run whose task is moved back to To Do, and the live checks listed under "What the verification plan missed". I ran no live scratch factoryd; that is left to the verify step.
Evidence: /Users/josh/.factory/runs/39/evidence/round-3/build-typecheck.log: build and typecheck output for all packages, no errors
/Users/josh/.factory/runs/39/evidence/round-3/tests.log: full `pnpm -r test` output for web, core and daemon, all passing

Review of run 39 by opus: nothing blocks merging
Both round-2 blocking findings are fixed. A retried run whose task was already In Progress now waits for approval, using a run.planStarted event that records taskActive, and a feature parent's run skips the plan step and base-sync. Engine tests cover both, and the docs match the code. Minor gaps remain: no watcher test for the taskActive skip, the retry test sets the task status instead of calling retryRun, and the verify step tried only approval from the web app.

Evidence for run 39: 5 pass, 3 fail
Failing: AC 1, DoD 1, DoD 2
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-71?run=39
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-08T22:28:09Z

---

executor: factory 902bef6-dirty
run: 39
starting: worktree

---

author: factory
created: 2026-12-09T14:51:02Z

---

executor: factory
run: 39
merged: 4c100df3b065211e65918f19316ad4ffffd64726
branch: main
merge-time tests: passed
feature branch feature/TASK-71 deleted

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 39 (branch factory/TASK-71-r1) into main as commit 4c100df3b065211e65918f19316ad4ffffd64726.

Subtasks:
- TASK-71.1: Engine: plan step before claim
- TASK-71.2: Engine and CLI: approve a plan
- TASK-71.3: Web app: review and approve a plan
- TASK-71.4: Implement works from the approved plan

Feature branch feature/TASK-71: deleted.

Round 2:
Changed: Resolved all 15 merge conflicts from main (TASK-23 concurrency, TASK-59 resume, TASK-72 feature branches) and committed the merge (4003f2e). Both sides kept in the engine, daemon, web and doc files. Specific calls:
- The decisions-table migration (approve-plan kind) is now appended as the last migration, after main's three.
- The web `stateLabel` is merged into one function that takes a state string or a run. It gives the plan-waiting labels and "queued (#N)".
- The verify prompt keeps the approved verification plan and adds main's feature-merge section.
- The duplicate `RUN_STATE` import in api-routes.ts is removed.
- Main's `resume.test.ts` and `concurrency.test.ts` queue helpers now add a done claim step, so those runs skip the new plan step.
- Docs are merged: repoStructure, systemArchitecture, factory-design.
Verified: Ran `pnpm -r build` and `pnpm -r typecheck`: both clean. Ran `pnpm -r test`: web 271 passed, core 761 passed (3 skipped). Daemon failed one test on the first full run: the engine-host test that approves the plan by hand-moving the task to In Progress. It passes alone and the daemon suite passed twice in full on rerun (245/245), so it looks like a timing flake under parallel load, but I did not find a cause. No conflict markers remain in the source or docs. I ran no live scratch factoryd; that is left to the verify step.
Left: Possible flake in the daemon engine-host test "approves the plan when the operator moves the task to the active status by hand". Worth watching in the next verify run.

Round 3:
Changed: Fixed both blocking findings and committed (5e4050d).
1. A retried run no longer approves its own plan. The plan step now appends a `run.planStarted` event recording whether the task was already In Progress when planning began. `parkForPlanApproval` and the watcher's `runsApprovedByHand` both skip a run whose event says the task was already active. That run waits for the web app or `factory approve`. A move to In Progress made while the plan is being made still approves it. One behaviour change: a move made before planning starts now counts as already active. I changed the old test that covered that case so the move happens during planning.
2. A parent's feature merge run now skips the plan step and base-sync and is claimed at once. This matches factory-design.md line 421, so the design doc needed no change.
Also fixed the misplaced doc comment on `abortDecisionComment` and `planAbortedComment` in constants.ts, and added a paragraph on both rules to systemArchitecture.md.
New tests, using `queueUnclaimed` so they go down the trigger's path: a retried run whose task is active parks in `awaiting-plan` with no decision and no claim step, and a feature parent's run has no plan session and no plan step.
Verified: Ran `pnpm -r build` and `pnpm -r typecheck`: no errors. Ran `pnpm -r test`: web 271 passed, core 763 passed (3 skipped), daemon 245 passed.
Left: There is no direct watcher unit test for the skip on a retried run. The engine park path is tested, and the watcher reads the same event. I did not touch the other review points: the `AWAITING_PLAN_RUN_STATE` duplicate in evaluate.ts, the awaiting-plan run whose task is moved back to To Do, and the live checks listed under "What the verification plan missed". I ran no live scratch factoryd; that is left to the verify step.

Review: nothing blocked merging. Both round-2 blocking findings are fixed. A retried run whose task was already In Progress now waits for approval, using a run.planStarted event that records taskActive, and a feature parent's run skips the plan step and base-sync. Engine tests cover both, and the docs match the code. Minor gaps remain: no watcher test for the taskActive skip, the retry test sets the task status instead of calling retryRun, and the verify step tried only approval from the web app.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
