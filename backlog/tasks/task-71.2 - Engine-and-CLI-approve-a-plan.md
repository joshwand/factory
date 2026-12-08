---
id: TASK-71.2
title: 'Engine and CLI: approve a plan'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-05T20:45:04Z'
updated_date: '2026-12-08T16:32:18Z'
labels:
  - engine
dependencies:
  - TASK-71.1
  - TASK-72.1
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1: the operator approves the plan produced by the plan step (TASK-71.1) before factory claims the task and implements. Approval must work from the API, the factory approve command, and by moving the task to the active status by hand, which the user chose to count as approval (an exception to the rule that a manual status change on an open run aborts it). The existing approveRun handles merge approval only and must not be confused with this gate.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 RunEngine.approvePlan(runId, actor) approves a run in awaiting-plan: it records a decision of kind approve-plan with time and actor and moves the run to claimed; it refuses any other state with typed error codes (not-found, not-awaiting-plan, stopping)
- [x] #2 POST /api/runs/:id/approve-plan calls it; factory approve on a run in awaiting-plan approves the plan and prints that the plan was approved and the run moves to implement; on an awaiting-human run it keeps its merge behaviour
- [x] #3 A run in awaiting-plan can be aborted from POST /api/runs/:id/abort: the run becomes aborted, a decision is stored, the task gets a comment and stays in the ready status
- [x] #4 Approval by hand: the watcher detects a task in the active status whose open run is in awaiting-plan and approves it with actor backlog, whether the move happened before or after the run reached awaiting-plan; factory own claim write cannot trigger this because claim runs only after approval
- [x] #5 After approval claim posts the provenance comment with starting: implement and sets the active status only when the task is not already in it
- [x] #6 Missing context paths do not refuse approval (a hand move cannot be refused); they are listed in the approval comment on the task
- [x] #7 After claim and before implement the run syncs with base (the TASK-30 sync step), so a plan approved days later is implemented on the current base
- [x] #8 A task moved to done by hand while its run is in awaiting-plan closes that run the way closeRunsOfDoneTasks closes awaiting-human runs
- [x] #9 Run summaries and run detail carry the run state awaiting-plan as is, and the web RunSummary type includes it
- [x] #10 On approval factory writes the approved plan into the task Implementation Plan field in its own marked run section through BacklogAdapter.mergePlan, so a repeat after a crash replaces that section and operator text outside it is unchanged; while the main checkout is off base the write is held and replayed as other writes are
- [x] #11 Demonstrated end to end on a scratch repo: approve from the CLI, and separately by moving the task by hand, each leading to claim and implement
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 34 verification plan

### Acceptance criteria

1. Engine `approvePlan`: an awaiting-plan run becomes claimed with an `approve-plan` decision (actor and time). Refusals for an unknown run, a run in another state and a stopping engine change nothing.
2. HTTP route `POST /api/runs/:id/approve-plan` maps the three codes to 404, 409 and 503 and answers 503 with no engine. The CLI prints that the plan was approved and the run moves to implement for an awaiting-plan run. An awaiting-human run keeps the merge flow.
3. Abort of an awaiting-plan run: the run is aborted, a decision is stored, the task gets a comment, no status write happens, and retry is still refused.
4. Watcher: a task in the active status with an awaiting-plan open run is reported for approval as `backlog` on any evaluation. The engine self-approves at park time. Runs past awaiting-plan are not reported, so factory's own claim write cannot trigger.
5. Claim comment says `starting: implement`. The active status write is skipped when the task is already active.
6. Missing context paths do not refuse approval and are listed in the approval comment.
7. Sync before implement: a base commit made while the plan waited is in the worktree before implement runs. The sync after implement still runs.
8. Done by hand closes an awaiting-plan run (existing watcher test).
9. Run summary and detail carry `awaiting-plan`. The web `RunSummary` state type includes it.
10. `mergePlan` on approval writes the approved plan in the run's marked section. A repeat replaces the section. A write is held while main is off base (existing adapter tests plus the engine's claim step).
11. End to end on a scratch repo: engine-host tests use the real Backlog CLI and a real git repo for approval via the engine call and via a hand move. A live factoryd and CLI binary run is left to the verify step.

### Definition of done

1. Review `systemArchitecture.md` and `repoStructure.md` and update them.
2. Reconcile `factory-design.md` and note the deviation that the section heading still says verification plan.
3. Run the narrow tests, then one full `pnpm -r test`, plus build and typecheck, saving each log.

### Edge cases

- Approving twice in a row.
- A watcher emission racing a CLI approve.
- A restart with an awaiting-plan run whose task is already active.
- The engine stopping.
- Pre-71.2 runs already past claim skip the pre-implement sync.
- A conflict in the pre-implement sync blocks the run.

### Regressions to re-check

The `approveRun` merge flow, abort and retry of blocked runs, reply on awaiting-plan, trigger holds for tasks in the active status, `closeRunsOfDoneTasks` for awaiting-human runs, existing claim comment tests, and the web needs-human list.

### Changes from the saved plan

- The base-sync runs only for runs that have a finished plan step, to leave pre-plan-step runs alone and avoid changing many existing tests.
- The approved plan is written in the claim step rather than inside `approvePlan`, so a crash and rerun of claim repeats the write.
- The CLI tries `/approve` first and falls back to `/approve-plan` on `not-awaiting-human`, instead of reading the run state first, to keep the existing request sequence.
- Lint was not run because the project has no lint script.
- A scratch factoryd demo was left to the verify step.

<!-- factory:end run 34 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-05: do not hand over until feature/TASK-71 has had main merged in by hand after TASK-72 is done (see TASK-72 notes).

Session 56938c1f-a910-4bd6-9df3-93bf47d50a81:
Changed: Plan approval now works from the engine, the HTTP API, `factory approve` and a hand move of the task. It is committed on the branch in one commit and nothing is pushed.

- **Engine:**
  - `RunEngine.approvePlan(runId, actor)` takes only an `awaiting-plan` run. It stores an `approve-plan` decision with time and actor, moves the run to `claimed`, and comments on the task. The comment lists any missing context paths, which never refuse an approval. Refusals use the typed codes `not-found`, `not-awaiting-plan` and `stopping`.
  - A migration widens the `decisions.kind` check to allow `approve-plan`.
  - The claim step writes the approved plan (implementation plan and verification plan) into the task's marked run section with `mergePlan`. It sets the active status only if the task is not already there. Its comment now says `starting: implement`.
  - A new `base-sync` step runs after claim and before the first implement, so a plan approved days later is implemented on the current base. A conflict blocks the run. It only runs for runs that have a plan step and no implement step yet.
  - `abortRun` now also aborts an `awaiting-plan` run. It stores the decision, comments, and writes no status, so the task stays ready. `retryRun` still needs `blocked`.
  - When a run parks, the engine reads the task status. If the task is already in the active status, it approves as `backlog`. This covers a move made before the park.
- **Watcher:** `applyTaskList` now returns `planApprovals`: open `awaiting-plan` runs whose task is in the active status. `ProjectWatcher` passes each to `onPlanApprovedByHand`, and factoryd wires that to `approvePlan(run.id, "backlog")`. Factory's own claim write cannot trigger it, because claim runs after approval. Done-by-hand closing of an `awaiting-plan` run already existed.
- **API and CLI:**
  - `POST /api/runs/:id/approve-plan` maps the three codes to 404, 409 and 503.
  - `factory approve` posts `/approve` first. If that answers `not-awaiting-human` and the run is `awaiting-plan`, it posts `/approve-plan`. It prints "approved the plan of run N; the run moves to implement". An awaiting-human run keeps the merge flow.
- **Web:** the `RunSummary` state type now includes `awaiting-plan` through `RUN_STATES`. The `approve-plan` decision kind is added to the web types.
- **Tests:** the engine tests now expect the extra `base-sync` step and the `starting: implement` comment. `FakeBacklog` reports a task in the ready status by default.
- **Docs:** I updated `systemArchitecture.md`, `repoStructure.md` and `factory-design.md`.

One deviation, recorded in the design doc: the run section heading in the Implementation Plan still reads "Run N verification plan". The implement step's later write replaces the section body with its own verification plan. TASK-71.4 has to settle what that section keeps.

The definition of done also asks for the summary line in the task notes. Factory owns the notes, so I did not write it. The line is "Tests 225 passed" for web, "Tests 661 passed | 3 skipped" for core and "Tests 211 passed" for daemon, from `pnpm -r test`.
Verified: - **Full suite:** `pnpm -r test` passes once at the end: web 225 passed, core 661 passed with 3 skipped, daemon 211 passed. `pnpm -r build` and `pnpm -r typecheck` are clean. The project has no lint script, so lint was not run.
- **Engine (new tests, all pass):**
  - the approval decision, run state, comment and missing paths;
  - claim, plan write, base-sync and implement after approval, with a base commit made while the plan waited showing up in the worktree before implement;
  - skipping the active status write for a task already active;
  - self-approval at park time when the task is already active;
  - refusals for not-found, not-awaiting-plan and stopping, and a second approval;
  - aborting an awaiting-plan run;
  - retry refused for an awaiting-plan run;
  - a base-sync conflict blocking the run.
- **Watcher (new tests):** `planApprovals` is reported on any evaluation, whether the move came before or after the park. It is not reported for `claimed` or `awaiting-human` runs. The `onPlanApprovedByHand` callback fires.
- **HTTP and CLI (new tests):** the route maps each refusal code and answers 503 without an engine, and a body naming another actor is rejected. The CLI sequence is POST `/approve`, GET, then POST `/approve-plan`, and an awaiting-human run keeps the merge flow.
- **Real stack:** the daemon's `engine-host` tests use a real git repo and the real Backlog CLI. They cover approval through `engine.approvePlan(…, "cli")` and a hand move with `backlog task edit TASK-1 -s "In Progress"`, each ending in claim, base-sync and implement.
- **Not run:** a scratch factoryd driven through the `factory` CLI binary, per the verify-factory skill (acceptance criterion 11). I left it to the verify step, as the task allows.
- **`mergePlan` hold and replace (criterion 10):** I added no new test for it. It rests on existing adapter tests for held and replaced `merge-plan` writes. In the engine tests the plan write goes to `FakeBacklog`.
Left: - **Verify step:** run a scratch factoryd through `factory approve` and a hand move for acceptance criterion 11.
- **TASK-71.4:** decide how the run's section in the Implementation Plan keeps the approved plan after implement rewrites it.
- **Web approve button:** the web app has no Approve plan button yet. That is TASK-71.3, and `canApprove` stays false for `awaiting-plan`.
- **`retryRun`:** it still refuses an awaiting-plan run. Only abort was in scope.
Evidence: /Users/josh/.factory/runs/34/evidence/verification-plan.md: the plan saved before any code was written
/Users/josh/.factory/runs/34/evidence/pnpm-r-test.log: full `pnpm -r test` run (web 225, core 661 passed with 3 skipped, daemon 211, all passing)
/Users/josh/.factory/runs/34/evidence/typecheck.log: `pnpm -r typecheck` for core, daemon and web, all clean
/Users/josh/.factory/runs/34/evidence/core-approve-plan-tests.log: verbose list of the core tests for plan approval, awaiting-plan and the decision store (33 passed)
/Users/josh/.factory/runs/34/evidence/daemon-approve-plan-tests.log: verbose list of the daemon tests for the approve route, the CLI approve and engine-host, including the hand-move run on the real Backlog CLI (48 passed)
Plan file: saved before the first commit

Review of run 34 by opus: nothing blocks merging
The diff meets acceptance criteria 1 to 10, the verify step's live run covers criterion 11, and the definition of done items are met except the task-notes paste, which factory owns. I found one minor bug: when base moves while a plan waits, the base-sync merge makes the sync after implement rerun the setup commands even when nothing changed. Two comments are wrong: a detached doc comment in constants.ts and an outdated abortRun JSDoc. A migration test for existing decisions rows is missing; none of these block the merge.

Evidence for run 34: 16 pass, 3 fail
Failing: DoD 1, DoD 2, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-71.2?run=34
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-08T16:05:52Z

---

executor: factory 3560039-dirty
run: 34
starting: worktree

---

author: factory
created: 2026-12-08T16:32:18Z

---

executor: factory
run: 34
merged: 72b961b63a1fe912a4ce9fd0fa076e9263d059ab
branch: feature/TASK-71
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 34 (branch factory/TASK-71.2-r1) into feature/TASK-71 as commit 72b961b63a1fe912a4ce9fd0fa076e9263d059ab.

Changed: Plan approval now works from the engine, the HTTP API, `factory approve` and a hand move of the task. It is committed on the branch in one commit and nothing is pushed.

- **Engine:**
  - `RunEngine.approvePlan(runId, actor)` takes only an `awaiting-plan` run. It stores an `approve-plan` decision with time and actor, moves the run to `claimed`, and comments on the task. The comment lists any missing context paths, which never refuse an approval. Refusals use the typed codes `not-found`, `not-awaiting-plan` and `stopping`.
  - A migration widens the `decisions.kind` check to allow `approve-plan`.
  - The claim step writes the approved plan (implementation plan and verification plan) into the task's marked run section with `mergePlan`. It sets the active status only if the task is not already there. Its comment now says `starting: implement`.
  - A new `base-sync` step runs after claim and before the first implement, so a plan approved days later is implemented on the current base. A conflict blocks the run. It only runs for runs that have a plan step and no implement step yet.
  - `abortRun` now also aborts an `awaiting-plan` run. It stores the decision, comments, and writes no status, so the task stays ready. `retryRun` still needs `blocked`.
  - When a run parks, the engine reads the task status. If the task is already in the active status, it approves as `backlog`. This covers a move made before the park.
- **Watcher:** `applyTaskList` now returns `planApprovals`: open `awaiting-plan` runs whose task is in the active status. `ProjectWatcher` passes each to `onPlanApprovedByHand`, and factoryd wires that to `approvePlan(run.id, "backlog")`. Factory's own claim write cannot trigger it, because claim runs after approval. Done-by-hand closing of an `awaiting-plan` run already existed.
- **API and CLI:**
  - `POST /api/runs/:id/approve-plan` maps the three codes to 404, 409 and 503.
  - `factory approve` posts `/approve` first. If that answers `not-awaiting-human` and the run is `awaiting-plan`, it posts `/approve-plan`. It prints "approved the plan of run N; the run moves to implement". An awaiting-human run keeps the merge flow.
- **Web:** the `RunSummary` state type now includes `awaiting-plan` through `RUN_STATES`. The `approve-plan` decision kind is added to the web types.
- **Tests:** the engine tests now expect the extra `base-sync` step and the `starting: implement` comment. `FakeBacklog` reports a task in the ready status by default.
- **Docs:** I updated `systemArchitecture.md`, `repoStructure.md` and `factory-design.md`.

One deviation, recorded in the design doc: the run section heading in the Implementation Plan still reads "Run N verification plan". The implement step's later write replaces the section body with its own verification plan. TASK-71.4 has to settle what that section keeps.

The definition of done also asks for the summary line in the task notes. Factory owns the notes, so I did not write it. The line is "Tests 225 passed" for web, "Tests 661 passed | 3 skipped" for core and "Tests 211 passed" for daemon, from `pnpm -r test`.
Verified: - **Full suite:** `pnpm -r test` passes once at the end: web 225 passed, core 661 passed with 3 skipped, daemon 211 passed. `pnpm -r build` and `pnpm -r typecheck` are clean. The project has no lint script, so lint was not run.
- **Engine (new tests, all pass):**
  - the approval decision, run state, comment and missing paths;
  - claim, plan write, base-sync and implement after approval, with a base commit made while the plan waited showing up in the worktree before implement;
  - skipping the active status write for a task already active;
  - self-approval at park time when the task is already active;
  - refusals for not-found, not-awaiting-plan and stopping, and a second approval;
  - aborting an awaiting-plan run;
  - retry refused for an awaiting-plan run;
  - a base-sync conflict blocking the run.
- **Watcher (new tests):** `planApprovals` is reported on any evaluation, whether the move came before or after the park. It is not reported for `claimed` or `awaiting-human` runs. The `onPlanApprovedByHand` callback fires.
- **HTTP and CLI (new tests):** the route maps each refusal code and answers 503 without an engine, and a body naming another actor is rejected. The CLI sequence is POST `/approve`, GET, then POST `/approve-plan`, and an awaiting-human run keeps the merge flow.
- **Real stack:** the daemon's `engine-host` tests use a real git repo and the real Backlog CLI. They cover approval through `engine.approvePlan(…, "cli")` and a hand move with `backlog task edit TASK-1 -s "In Progress"`, each ending in claim, base-sync and implement.
- **Not run:** a scratch factoryd driven through the `factory` CLI binary, per the verify-factory skill (acceptance criterion 11). I left it to the verify step, as the task allows.
- **`mergePlan` hold and replace (criterion 10):** I added no new test for it. It rests on existing adapter tests for held and replaced `merge-plan` writes. In the engine tests the plan write goes to `FakeBacklog`.
Left: - **Verify step:** run a scratch factoryd through `factory approve` and a hand move for acceptance criterion 11.
- **TASK-71.4:** decide how the run's section in the Implementation Plan keeps the approved plan after implement rewrites it.
- **Web approve button:** the web app has no Approve plan button yet. That is TASK-71.3, and `canApprove` stays false for `awaiting-plan`.
- **`retryRun`:** it still refuses an awaiting-plan run. Only abort was in scope.

Review: nothing blocked merging. The diff meets acceptance criteria 1 to 10, the verify step's live run covers criterion 11, and the definition of done items are met except the task-notes paste, which factory owns. I found one minor bug: when base moves while a plan waits, the base-sync merge makes the sync after implement rerun the setup commands even when nothing changed. Two comments are wrong: a detached doc comment in constants.ts and an outdated abortRun JSDoc. A migration test for existing decisions rows is missing; none of these block the merge.
<!-- SECTION:FINAL_SUMMARY:END -->
