---
id: TASK-97
title: engine - a fix should set task status back to 'in progress'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T04:50:00Z'
updated_date: '2026-12-11T05:05:55Z'
labels: []
dependencies: []
---

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 68 verification plan

### Implementation plan

Reading of the task: the task text is empty, so I read it as follows. After the engine finishes a run it sets the Backlog task to the review status (Pending Review) at the end of the evidence step (engine.ts ~line 2665). A send-back from the human (`sendBack`) or a conflict fix at merge time then starts a fix round with `startRound(runId, "fix", ...)`. Nothing moves the task back, so it sits in Pending Review while the agent works. The fix is to set it back to the active status (In Progress, `ctx.config.statusMap.active`) when a fix step begins.

Steps:

1. In `packages/core/src/engine/engine.ts`, add a private helper next to `taskIsActive` (~line 1065), for example `reactivateForFix(taskId, ctx)`. It reads the task with `ctx.backlog.getTask`. Only when the status equals `ctx.config.statusMap.review` does it call `ctx.backlog.setStatus(taskId, ctx.config.statusMap.active)`. Any other status is left alone: Done, To Do, or an In Progress the operator already set. It is idempotent, so a fix step resumed after a restart does nothing extra. A read or write failure is logged through `this.options.log` and does not block the run, the same way other cosmetic Backlog writes are handled (see `parkForPlanApproval`). Reuse the existing constants and do not add magic strings.
2. Call the helper at the start of `fix()` (~line 1174), before `runAskableStep`. Every fix round passes through this method: a human send-back, an automatic review round, and a sync conflict round. Automatic review rounds start before the evidence step, so the task is still active and the helper does nothing. Send-back rounds and merge-time conflict rounds are the ones it changes.
3. Add a short comment on the helper that says what it does (moves a task waiting for review back to the active status when a fix step starts). Do not write changelog-style comments.
4. Tests in `packages/core/src/engine/engine.test.ts`. The `FakeBacklog` reports a fixed `taskStatus` and does not follow `setStatus`, so set `backlog.taskStatus = TEST_STATUSES.review` in the new tests. Existing tests keep the default ready status, so their status assertions (for example `[active, review]` at lines 330 and 2051) should stay unchanged. Add:
   - a test that follows the existing send-back tests: run to awaiting-human, set `taskStatus` to review, call `sendBack`, process, and expect `backlog.statuses` to contain `{ status: TEST_STATUSES.active }` before the run reaches review again, then review last;
   - a test where the task is not in review (for example Done or active): a fix round makes no `setStatus` call;
   - a test where `setStatus` or `getTask` throws: the fix step still runs and the run is not blocked.
   Note: the existing test at line 1712 uses `queue("TASK-97")` as an arbitrary id, unrelated to this task.
5. Check the docs: `grep` `_memory/knowledgeBase/designs/factory-design.md` and `_memory` for where the status flow is described (Pending Review on finish, In Progress on claim), and add a line about send-back moving the task back to In Progress. Check that the web task page and board do not assume a status that this change would break (grep `statusMap.review` in packages/daemon and packages/web).
6. Run `export PATH="$HOME/.asdf/shims:$PATH"; pnpm -r build && pnpm -r test` (and the lint and typecheck scripts in package.json).

Open point: this guards on the task being in the review status. If the operator wants the move unconditional, drop the guard. I picked the guard so a task already in Done or manually parked is not dragged back.

### Verification plan

The task has no written acceptance criteria and no definition of done items. I will verify against the stated title: "a fix should set task status back to 'in progress'". I will check these:

### Unit tests (covers the title at engine level)
- Run `pnpm -r test` and `pnpm -r build` / typecheck / lint with the asdf PATH prefix. Evidence: the full output, with the new tests named and passing.
- New test: a send-back from review (task status Pending Review) records a `setStatus(active)` call before the run returns to review. Evidence: the test output.
- Edge cases, each its own test: the task is not in the review status (Done or already active), so no `setStatus` is made; `getTask` or `setStatus` throws, so the fix step still runs and the run is not blocked; an automatic review fix round (status still active) makes no extra write; a restart that resumes the fix step makes no duplicate write.
- Regression: all existing status-sequence assertions still pass (the `[active, review]` tests).

### Running app (skill verify-factory, a scratch factoryd from this checkout)
- Run `$S/launch.sh`, then `$S/doctor.sh`. Run `$S/seed-agent-task.sh question` to get a real agent run. It spends about $0.2 to $0.5 on Haiku under the scratch cap, which is inside the $2 allowance. Answer the question with `factory reply` (or the web reply form) and let the run reach awaiting-human with the task in Pending Review. Check with `backlog task view` or the task file under the scratch project's `backlog/tasks/`.
- Send the run back with a short comment through the real path: the web app's send-back control on the task page if one exists, otherwise `$S/drive.py api` with a POST to the send-back endpoint, or the CLI. That agent fix round costs about $0.2 to $0.5 and stays under the scratch cap of $0.50.
- Evidence: a screenshot of the board and task page before (task in Pending Review) and during the fix round (task in the In Progress column), cropped with `snap --focus`, with the `-full.png` companions. Also the task file's `status:` line, `sqlite3 -readonly <home>/state.db "select id, round, state from runs"` showing the new round, and the `/api/runs` response. Then let the run reach review again and confirm the task ends in Pending Review.
- Nearby features to re-check: the board lanes and the Needs you strip (`drive.py journey board`), the task page (`journey task-page`) and the runs view (`journey runs`) still show no `.error-banner`; the claim step still sets In Progress on a first run; an automatic review fix round leaves the status as In Progress.
- Finish with `$S/cleanup.sh`, confirm port 4747 is unchanged, and copy the evidence into the task's evidence folder. Total expected live spend is under $1, within the $2 allowance. If the agent run is flaky or hits the cap, report it and do not claim the live check passed.

<!-- factory:end run 68 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session fcd65efb-7ea8-41c7-b2f3-7b8cd7035b37:
Changed: In engine.ts, a new private helper reactivateForFix runs at the start of fix(). If the task is in the review status, it sets it to the active status (In Progress). Any other status is left alone, and a read or write failure is logged and does not block the run. I added 3 tests to the sendBack block in engine.test.ts. I also added a line about this to factory-design.md, in the evidence step description. Committed on the branch.
Verified: `pnpm -r build` and `pnpm -r test` passed: core 848 passed (3 skipped), daemon 267, web 318. `pnpm typecheck` passed in all three packages. The 3 new tests cover review -> active before the run returns to review, no write when the status is Done, and the fix step still running when the setStatus write fails. I did not add a getTask-throws test. I also did not add separate tests for an automatic review round or a restart that resumes the fix step. The existing status-sequence assertions are unchanged and still pass. I grepped the daemon and web code for statusMap.review and found no assumptions the change would break. There is no separate lint script in package.json.
Left: The live scratch-daemon check from the verify-factory skill was not run, per the instruction to leave live demos to the verify step.
Evidence: /Users/josh/.factory/runs/68/evidence/build-and-test.log: full build and test output for all packages.
/Users/josh/.factory/runs/68/evidence/typecheck.log: typecheck output for all packages.

Review of run 68 by opus: nothing blocks merging
The change moves a task from Pending Review back to In Progress at the start of every fix round (send-back, sync conflict, or automatic review), and the new engine tests show it; nothing blocks the merge. Minor point: the status check runs before the "fix step already done" check, so resuming a round can reset a task that is in review by hand or after a crash. The planned tests for automatic rounds and restarts were never written, and the board journey failure was left unconfirmed.

Evidence for run 68: 6 pass, 1 fail
Failing: check 6
Run page: http://127.0.0.1:4747/p/factory/t/TASK-97?run=68

Fix round 2 (human comment), session fcd65efb-7ea8-41c7-b2f3-7b8cd7035b37:
Changed: Test-only changes in engine.test.ts; engine code is unchanged this round. I added three tests and strengthened one. (1) An automatic review fix round, with the task already active, makes no extra status write: statuses are only [review]. (2) A send-back fix step cut off by a restart and resumed by a second engine writes the active status once, not twice, and the run ends in review. (3) A getTask failure during the fix step still lets the step run, is logged, and makes no status write. (4) The existing setStatus-failure test now also asserts that the error is logged. The `awaiting` test helper now accepts an optional `log` callback. Committed as 6c88085.
Verified: `pnpm -r test` passed: core 851 passed (3 skipped), daemon 267, web 318. `pnpm typecheck` ran with the output saved. The targeted engine run (status/send/fix filter) passed 51 tests, including the new ones. The restart test simulates the real backlog by setting the fake's reported status to active after the first engine's write, because FakeBacklog does not follow setStatus. The idempotence it shows therefore comes from the status guard, as intended.
Left: 
Evidence: /Users/josh/.factory/runs/68/evidence/round-2/engine-tests.log: targeted engine test run, 51 passed.
/Users/josh/.factory/runs/68/evidence/round-2/all-tests.log: full `pnpm -r test` output for core, daemon and web, all passing.
/Users/josh/.factory/runs/68/evidence/round-2/typecheck.log: typecheck output for all packages.

Review of run 68 by opus: nothing blocks merging
The fix step now moves a task in Pending Review back to In Progress, and the new tests cover the send-back, other statuses, write and read failures with logging, an automatic review round and a restart. The previous review had no blocking findings. Its minor point is still open: the engine checks the status on every resume of a fix round, even when the fix step is already finished. Nothing blocks the merge.

Evidence for run 68: 4 pass, 1 fail
Failing: AC 1
Run page: http://127.0.0.1:4747/p/factory/t/TASK-97?run=68
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:35:36Z

---

executor: factory
run: 68
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:36:16Z

---

executor: factory
run: 68
plan: approved by web

---

author: factory
created: 2026-12-11T03:36:17Z

---

executor: factory 5eb57de-dirty
run: 68
starting: implement

---

author: factory
created: 2026-12-11T04:00:17Z

---

executor: factory
run: 68
sent back by: web
fix round: 2
comment: fix the following gaps in the verification plan:
-Planned edge cases with no tests. The plan promised separate tests for two cases: an automatic review fix round makes no extra write, and a restart that resumes the fix step makes no duplicate write. Neither test exists. The implementer's results admit both are "covered only by full suite pass", which is not evidence for either case.
- Logging not checked. The failure test (TASK-S1c) shows the fix step still runs when setStatus throws. It does not assert that the error is logged, and it does not cover getTask throwing.

---

author: factory
created: 2026-12-11T04:35:07Z

---

executor: factory
run: 68
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-11T04:52:48Z

---

executor: factory
run: 68
resumed by: web
from step: verify

---

author: factory
created: 2026-12-11T05:05:55Z

---

executor: factory
run: 68
merged: 52fd64af8288bca59ee972b0d1e6beb29412c5dc
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 68 (branch factory/TASK-97-r1) into main as commit 52fd64af8288bca59ee972b0d1e6beb29412c5dc.

Round 1:
Changed: In engine.ts, a new private helper reactivateForFix runs at the start of fix(). If the task is in the review status, it sets it to the active status (In Progress). Any other status is left alone, and a read or write failure is logged and does not block the run. I added 3 tests to the sendBack block in engine.test.ts. I also added a line about this to factory-design.md, in the evidence step description. Committed on the branch.
Verified: `pnpm -r build` and `pnpm -r test` passed: core 848 passed (3 skipped), daemon 267, web 318. `pnpm typecheck` passed in all three packages. The 3 new tests cover review -> active before the run returns to review, no write when the status is Done, and the fix step still running when the setStatus write fails. I did not add a getTask-throws test. I also did not add separate tests for an automatic review round or a restart that resumes the fix step. The existing status-sequence assertions are unchanged and still pass. I grepped the daemon and web code for statusMap.review and found no assumptions the change would break. There is no separate lint script in package.json.
Left: The live scratch-daemon check from the verify-factory skill was not run, per the instruction to leave live demos to the verify step.

Round 2:
Changed: Test-only changes in engine.test.ts; engine code is unchanged this round. I added three tests and strengthened one. (1) An automatic review fix round, with the task already active, makes no extra status write: statuses are only [review]. (2) A send-back fix step cut off by a restart and resumed by a second engine writes the active status once, not twice, and the run ends in review. (3) A getTask failure during the fix step still lets the step run, is logged, and makes no status write. (4) The existing setStatus-failure test now also asserts that the error is logged. The `awaiting` test helper now accepts an optional `log` callback. Committed as 6c88085.
Verified: `pnpm -r test` passed: core 851 passed (3 skipped), daemon 267, web 318. `pnpm typecheck` ran with the output saved. The targeted engine run (status/send/fix filter) passed 51 tests, including the new ones. The restart test simulates the real backlog by setting the fake's reported status to active after the first engine's write, because FakeBacklog does not follow setStatus. The idempotence it shows therefore comes from the status guard, as intended.

Review: nothing blocked merging. The fix step now moves a task in Pending Review back to In Progress, and the new tests cover the send-back, other statuses, write and read failures with logging, an automatic review round and a restart. The previous review had no blocking findings. Its minor point is still open: the engine checks the status on every resume of a fix round, even when the fix step is already finished. Nothing blocks the merge.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
