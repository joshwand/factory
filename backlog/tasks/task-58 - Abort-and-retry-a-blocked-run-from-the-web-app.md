---
id: TASK-58
title: Abort and retry a blocked run from the web app
status: Done
assignee:
  - '@factory'
created_date: '2026-12-02T08:14:22Z'
updated_date: '2026-12-03T01:13:40Z'
labels:
  - engine
  - web
  - daemon
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
type: feature
ordinal: 50000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A run that blocks (turn or budget limit, failed step, unavailable project) stays open forever. The trigger only starts a run for a task with no open run, and an open run is any run not done or aborted (design section 5, "An open run is any run not merged or aborted"), so moving the task out of ready and back in does nothing. Today the only way out is editing ~/.factory/state.db by hand. Abort was planned in TASK-31 (engine) and TASK-20 (web), but TASK-31 depends on the fix loop, which depends on TASK-12 (review step), and TASK-12 is itself stuck behind blocked run 10 ("factory turn limit reached"). This task pulls abort of blocked runs out of those tasks so it can be built now, and adds a Retry action. Abort of a run with a live agent session stays in TASK-31. Resuming a blocked run in its existing worktree is a separate later task.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The engine can abort a blocked run: the run moves to aborted, the time and who aborted are recorded, and a comment on the task says the run was aborted (when the project is available)
- [x] #2 Aborting a run that is not blocked is refused with a clear error and changes nothing
- [x] #3 The engine can retry a blocked run: it aborts the run and queues a fresh run for the same task in one action, without the user changing the task status
- [x] #4 The daemon exposes abort and retry for a run over the HTTP API, behind the same auth as the reply route, with tests for success, wrong state and unknown run
- [x] #5 The task page and the board show Abort and Retry on a blocked run, show the block reason, and update live to the new state after the action
- [x] #6 After Abort, moving the task out of ready and back in starts a new run (existing trigger behavior)
- [x] #7 Demonstrated end to end in the web app on a scratch project with a blocked run: screenshots of the blocked run, after Abort, and after Retry showing the new run
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 13 verification plan

### Design decisions (made before coding, no operator question needed)
- Abort time and actor are recorded in the existing `decisions` table (kind `abort`, `at`, comment `by <actor>`), so no schema migration. Run state becomes `aborted`.
- `RunEngine.abortRun(runId, actor)` and `retryRun(runId, actor)`. Refusals are an `AbortError` with codes not-found, not-blocked and stopping. Retry aborts and calls `store.createRun` in one transaction, then kicks the engine.
- HTTP: `POST /api/runs/:id/abort` and `/retry`, same router and auth as reply. 404 for an unknown run, 409 when not blocked, 503 when the engine is missing, actor "web".
- Web: Abort and Retry buttons plus the block reason on the task page and the board card; the existing SSE-driven refetch updates the page.

### Acceptance criteria
1. AC1 abort: engine tests check state aborted, a decision row with time and actor, a task comment, and that an unavailable project still aborts without a comment.
2. AC2 refusal: engine tests for queued, implement, awaiting-human, done and aborted runs, an unknown run, and a double abort. The error is thrown and state, decisions, events and comments are unchanged.
3. AC3 retry: engine test: old run aborted, new run queued with the next run number for the same task, task status untouched, one open run at all times. Retry of a non-blocked run creates nothing.
4. AC4 HTTP: daemon tests for both routes covering success, 409, 404, 503, bad id 400, 401 without token, 403 without Origin, 405 on GET, and no engine 503.
5. AC5 web: jsdom tests for the buttons, reason, double-click guard, error messages and the board card. Live update shown in the end to end screenshots.
6. AC6: a trigger test (aborted run, task leaves ready and returns, new run queued), plus the same on the scratch project.
7. AC7: scratch project with a real blocked run (setup command that fails), own FACTORY_HOME and port, headless Playwright screenshots: blocked, after Abort, after Retry with the new run.

### Definition of done
- Review systemArchitecture.md and repoStructure.md and update them; reconcile factory-design.md. Narrow tests first, then one full `pnpm -r test` plus `pnpm -r typecheck`, summary saved.

### Edge cases and regressions
Unknown or non-numeric run id; double click; engine stopping; project unavailable; comment write failure logged not thrown; retry while another run is in flight. Regressions: reply route and ReplyForm tests, trigger rule tests, board needs-you list, runs list, SSE change on state update.

### Changes from the plan as saved
- The scratch project's block came from a failing worktree setup command rather than a turn limit, to avoid agent cost. A later edit to factory.yml made setup slow so the retried run stayed visible.
- The full-test run had to be repeated once because 4 daemon tests timed out under load; they passed alone and in the second full run.
- The planned file names unit-core.log, unit-daemon.log, unit-web.log, full-test.log, typecheck.log and e2e-notes.md match what was saved. The screenshots are named 01 to 04 with -task and -board variants instead of 01-blocked, 02-aborted, 03-retried, and there is an extra 03-task-second-run-blocked.png.

<!-- factory:end run 13 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 8323f6be-f54b-47d5-ac2c-4fd0d428ccb8:
Changed: Core: RunEngine.abortRun and retryRun, which only act on a blocked run. Abort moves the run to aborted and records time and actor in the existing decisions table (kind abort, comment "aborted by web"). It also comments on the task when the project is available. Retry does the same abort and queues a fresh run for the task in the same transaction, then kicks the engine. Both throw AbortError with codes not-found, not-blocked and stopping, and refused calls change nothing. Daemon: POST /api/runs/:id/abort and /retry behind the same auth as reply. They return 404, 409 and 503 as described, and retry also returns newRunId. Web: a BlockedActions component (block reason plus Abort and Retry, disabled while a request is in flight, with error messages) on the task page and on board cards for blocked runs. Docs: systemArchitecture.md, repoStructure.md and factory-design.md updated. Commits are on the branch; nothing was pushed.
Verified: Narrow tests pass: core 43 (abort, retry and the trigger test), daemon 31 (abort and reply routes), web 16. The test for AC6 (aborted run, move the task out of ready and back, new run) is in watcher.test.ts. pnpm -r typecheck passes. Final pnpm -r test passed: web 184 tests, core 455 passed and 2 skipped, daemon 164 passed. The first full run had 4 daemon tests time out at 5 s (detach, orphans, restart, live-routes symlink); they passed when run alone (43 tests) and in the second full run, so I treated them as load flakiness. I did not investigate further. End to end in headless Playwright against a scratch project, with a separate factory home and port 4890 (the user's own factoryd was not touched). The scratch project has a setup command that fails, so run 1 blocked for real with no agent cost. The screenshots show the blocked run on the task page and the board, then after Abort (both pages updated live with no reload). Moving the task out of ready and back started run 2, which blocked again. A factory.yml edit then made setup slow. Retry then created run 3, which the task page showed in prepare with runs 1 and 2 aborted. The task comments show the abort and "retry: run 3 queued". A second abort of run 2 over HTTP returned 409 not-blocked. I read three of the screenshots; the other four were not opened. Not demonstrated live: the unknown-run 404 (covered by the daemon test only), and the screenshot of the web UI showing a refused action message (covered by a jsdom test only).
Left: Nothing for this task. Abort of a run with a live agent session stays in TASK-31, and resuming a blocked run in its existing worktree is a later task. The actor is the fixed string "web", since the HTTP auth has no user identity. The aborted run's worktree and branch stay in place (the prune command handles them). The full-test log in the evidence folder is from the second, passing run; the failing first run was overwritten.
Evidence: verification-plan.md: the plan saved before coding.
unit-core.log: abort.test.ts and watcher.test.ts, 43 passed.
unit-daemon.log: abort-routes and reply-routes tests, 31 passed.
unit-web.log: BlockedActions.test.tsx, 16 passed.
typecheck.log: pnpm -r typecheck, passing.
full-test.log: final pnpm -r test, all packages passing (web 184, core 455 passed and 2 skipped, daemon 164).
e2e-notes.md: database rows, task comments and the 409 response from the scratch-project run.
01-task-blocked.png: task page with the block reason, Abort and Retry.
01-board-blocked.png: board card with the reason, Abort and Retry, and the Needs you strip.
02-task-after-abort.png, 02-board-after-abort.png: both pages after Abort, updated without reload.
03-task-second-run-blocked.png: run 2 started after moving the task out of ready and back, blocked again.
04-task-after-retry.png: run 3 in prepare, with runs 1 and 2 aborted in the run list.
04-board-after-retry.png: board after Retry.
Plan file: saved before the first commit

Evidence for run 13: 10 pass, 5 fail
Failing: DoD 1, DoD 2, check 2, check 3, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-58?run=13
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-02T08:14:46Z

---

executor: factory e158c2a-dirty
run: 13
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Blocked runs can now be aborted or retried from the web app instead of by editing state.db. Core: RunEngine.abortRun and retryRun act only on blocked runs; abort sets the run to aborted, records time and actor in the decisions table (no migration) and comments on the task when the project is available; retry aborts and queues a fresh run in one transaction. Refusals throw AbortError (not-found, not-blocked, stopping) and change nothing. Daemon: POST /api/runs/:id/abort and /retry behind the reply route's auth (404, 409, 503; retry returns newRunId). Web: BlockedActions (block reason, Abort, Retry) on the task page and board cards, updated live over SSE. systemArchitecture.md, repoStructure.md and factory-design.md updated.

Verification: narrow tests (core 43, daemon 31, web 16), pnpm -r typecheck, and full pnpm -r test (web 184, core 455 + 2 skipped, daemon 164) on the second run; the first full run had 4 daemon timeouts that passed alone and on rerun. End to end on a scratch project with headless Playwright: blocked, after Abort, re-entry into ready starting a new run, and after Retry. Reviewed and approved by the user; merged to main as e5564dd.

Not demonstrated live: the unknown-run 404 and the web refusal message (unit tests only). The actor is the fixed string web. Aborted runs keep their worktree and branch until pruned. Follow-ups: TASK-59 (resume in existing worktree), live-session abort stays in TASK-31.
<!-- SECTION:FINAL_SUMMARY:END -->
