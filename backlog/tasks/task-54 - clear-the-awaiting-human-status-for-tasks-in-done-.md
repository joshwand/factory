---
id: TASK-54
title: clear the "awaiting-human" status for tasks in done stage
status: Done
assignee:
  - '@factory'
created_date: '2026-12-02T05:31:00Z'
updated_date: '2026-12-02T08:08:50Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
not sure how these crop up. out of band something?
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 9 verification plan

### Cause and change
Nothing moves a run out of awaiting-human when the operator moves the task to Done outside factory. The change closes such runs in the watcher's apply step.

### Checks planned
1. Core watcher test: In Review to Done with an awaiting-human run closes the run, records an event, and drops it from listOpenRuns.
2. Stale case: the snapshot already shows Done and the run is awaiting-human; the next emission closes it.
3. Edge cases: queued, implement, verify, evidence and blocked runs are untouched; a task that isn't done keeps its run; a task with no run is a no-op; a custom done status name works; other tasks are unaffected; a repeated emission adds no second event.
4. Regression: a done task with a closed run queues no new run; the existing watcher tests and the full core, daemon and web suites pass.
5. Typecheck across the workspace, and lint if a script exists.
6. Web and API: openRun is null after the run closes, via an API-level or store-level assertion.

### Changes from the saved plan
- The repo has no lint script, so lint was skipped.
- The check on the tasks endpoint returning openRun null was not written as an API test. The store-level assertion (listOpenRuns empty) covers the underlying data.

<!-- factory:end run 9 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 616387f4-2d18-4b72-bc8a-a56a45a25d4e:
Changed: Nothing in factory ever moved a run out of awaiting-human when the operator moved the task to Done outside factory (a merge or a manual edit). The run stayed open and the board kept listing it under Needs you. Now, when the watcher applies a task list (packages/core/src/watcher/evaluate.ts), a task in the configured done status whose open run is awaiting-human gets that run set to state done. A `run.closedTaskDone` event is recorded, and the existing store change notification updates the web app. This also clears stale runs the first time a list is applied after restart. Runs that are queued, mid-flight (implement, verify, evidence) or blocked are not touched. Committed as 0aff54b.
Verified: Six new tests in watcher.test.ts, all passing: close on the move to Done with an event recorded; close a stale run for a task already stored as Done; leave queued, implement, verify, evidence and blocked runs alone; keep the run of a task that isn't Done and add no event for tasks with no run; honour a custom done status name without touching other tasks; a repeated emission adds no second event and queues no new run. The watcher test files pass (34 tests). Typecheck passes in all three packages. Full suites pass: core 437 passed with 2 skipped, daemon 148, web 168. I did not run a live factoryd check. The web effect (the run leaving Needs you) rests on the web app and the /api/projects/:slug/tasks route reading listOpenRuns. I did not add a test for that. No lint script exists in the repo.
Left: Blocked runs on a done task are deliberately left alone, since their worktrees are kept for pruning. They still show under Needs you. Say so if you want them closed too. I did not add a separate API-level test that the tasks endpoint returns openRun null after the run closes.
Evidence: /Users/josh/.factory/runs/9/evidence/verification-plan.md - the plan saved before any code was edited
/Users/josh/.factory/runs/9/evidence/core-watcher-tests.log - watcher test run (34 passed, including the 6 new tests)
/Users/josh/.factory/runs/9/evidence/typecheck.log - typecheck output for web, core and daemon
/Users/josh/.factory/runs/9/evidence/full-test-suites.log - full test output (core 437 passed with 2 skipped, daemon 148, web 168)
Plan file: saved before the first commit

Evidence for run 9: 3 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-54?run=9
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-02T07:44:26Z

---

executor: factory f2644ba
run: 9
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Factory now closes a run that is awaiting-human once its task reaches the done status outside factory, for example after a manual merge or a status edit. On each task-list sync, `applyTaskList` (packages/core/src/watcher/evaluate.ts) sets every such run to `done` and records a `run.closedTaskDone` event. Runs in any other state, blocked included, are left alone. Implemented by factory run 9 on branch factory/TASK-54-r2 (0aff54b) and merged to main with --no-ff as e0378e7 after the user approved. Core tests on the branch: 437 passed, 2 skipped. The running daemon picks this up only after a restart.
<!-- SECTION:FINAL_SUMMARY:END -->
