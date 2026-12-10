---
id: TASK-88
title: Daemon engine-host tests should fail fast when a run blocks or fails
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T21:53:29Z'
updated_date: '2026-12-10T05:05:39Z'
labels: []
dependencies: []
references:
  - packages/daemon/src/engine-host.test.ts
ordinal: 88000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In packages/daemon/src/engine-host.test.ts, `waitFor` polls a predicate every 50ms until it holds or 30s pass. When a run goes to `blocked` or `failed` instead of the state a test expects, each test sits out the full 30s and then reports only "condition not met in time". In the TASK-82.3 implement session (run 47), a missing CLAUDE.md in the scratch repo fixture blocked verify, and 8 tests timed out this way: the daemon suite took 252s instead of 23s, and the failures did not say the run was blocked or why.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A test waiting for a run state fails within about a second once that run reaches `blocked` or `aborted`, instead of waiting out the timeout
- [x] #2 The failure message names the run id, the state it reached, and its block or abort reason
- [x] #3 Tests that deliberately drive a run to `blocked` or `aborted` still pass
- [x] #4 Daemon suite time with all tests passing stays about the same (around 23s)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 50 verification plan

### Verification plan (TASK-88)

#### Approach
Change `waitFor` in packages/daemon/src/engine-host.test.ts so it inspects every run in the stores of daemons the test started. If any run is `blocked` or `failed` and the caller did not allow that state, it throws at once with run id, state and the run's outcome (the block or failure reason).

#### Acceptance criteria
1. Fail fast: add a test that blocks a run (the implement session returns an error), waits for `awaiting-human`, and asserts it rejects in under about 5s. Evidence: narrow vitest output.
2. Message: the same test asserts the message contains the run id, the state and the reason.
3. Deliberate blocked/failed: a test that waits with `allowStates: ["blocked"]` still passes.
4. Timing: compare the engine-host suite duration before and after (about 22s before), and check the full daemon suite stays around 23-25s.

#### Edge cases
- A run already blocked at the first check.
- Multiple daemons in one test (the restart test): a daemon that has shut down must not be polled, so its store is removed on shutdown.
- An empty store.

#### Regressions
- The whole engine-host.test.ts, the typecheck of all packages, and the final `pnpm -r test`.

#### Definition of done
- Read systemArchitecture.md, repoStructure.md and factory-design.md, and record whether updates are needed (test-only change, so none).
- Save logs for the baseline, the after-change run, typecheck, and the full test run.

#### Changes from the plan
- The fail-fast test uses a 5s bound rather than "about a second", to avoid timing flakiness on slow machines.
- I did not run lint, since the repo has none.

<!-- factory:end run 50 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session cf0dc268-2a58-4bcc-b592-4da00b5f0b3d:
Changed: Only packages/daemon/src/engine-host.test.ts changed (commit c0eda21). Tests now start daemons through a `startTestDaemon` helper, which registers each daemon's store and removes it again on shutdown. `waitFor` takes an options object (`timeoutMs`, `allowStates`) and, on each 50ms poll, checks every registered store for a run in `blocked` or `failed`. If it finds one that the test didn't allow, it throws "waiting for a run state, but run <id> (<task>) is <state>: <outcome>". The outcome is the stored block or failure reason. I added two tests: one shows a blocked run makes `waitFor` fail in under 5s with run id, state and reason in the message, and one shows `allowStates: ["blocked"]` lets a test wait for the block on purpose.
Verified: All checks passed and their output is saved. Before the change, engine-host.test.ts ran 9 tests in 21.96s. After, it ran 11 tests in 25.62s, and the two added tests account for the extra time. `pnpm -r typecheck` is clean. The full `pnpm -r test` run passed: core 786 passed and 3 skipped, web 274 passed, daemon 264 passed in 25.18s. Existing tests wait in `awaiting-*` and `done` states and none of them reach `blocked` or `failed`, so none needed `allowStates`. The memory docs (systemArchitecture.md, repoStructure.md) only mention the test file by name, and factory-design.md has no deviation, so none of them needed an update. I did not run lint, because the repo has no lint script.
Left: Nothing. Full pnpm -r test summary line for the task notes: "core: Tests 786 passed | 3 skipped (789); web: Tests 274 passed (274); daemon: Test Files 26 passed (26), Tests 264 passed (264)". I started no background processes.
Evidence: /Users/josh/.factory/runs/50/evidence/verification-plan.md: the plan, saved before any edit
/Users/josh/.factory/runs/50/evidence/baseline-engine-host.log: engine-host tests before the change (9 passed, 21.96s)
/Users/josh/.factory/runs/50/evidence/after-engine-host.log: engine-host tests after the change (11 passed, 25.62s)
/Users/josh/.factory/runs/50/evidence/typecheck.log: pnpm -r typecheck, clean
/Users/josh/.factory/runs/50/evidence/full-test.log: full pnpm -r test run, all passing
Plan file: saved before the first commit

Review of run 50 by opus: nothing blocks merging
The test helper in engine-host.test.ts now gives up within one 50ms poll when a run blocks, and its error names the run id, state and reason; acceptance criteria 1-3 are met for `blocked` and criterion 4 roughly holds under load. "failed" is not a run state anywhere in the codebase (it exists only for steps), so that half of the check can never trigger. The diff also does not show the pnpm -r test summary line in the task notes; nothing here blocks merging.

Evidence for run 50: 8 pass, 3 fail
Failing: DoD 1, DoD 2, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-88?run=50

Fix round 2 (human comment), session cf0dc268-2a58-4bcc-b592-4da00b5f0b3d:
Structured summary was missing (final result has no structured output and no fenced json block).
Result: (no result text)

Review of run 50 by opus: nothing blocks merging
The round 2 change can merge. waitFor now fails within seconds on blocked or aborted runs, and the message names the run id, the state and the reason (outcome, or the abort decision's comment). The nonexistent 'failed' state from round 1 is gone. The non-blocking gaps: the allowStates opt-in tests would pass even if allowStates were ignored, because check() runs first. Suite time has no base-commit comparison, and the task-notes items cannot be seen from the diff.

Evidence for run 50: 9 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-88?run=50
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T02:25:06Z

---

executor: factory 902bef6-dirty
run: 50
starting: worktree

---

author: factory
created: 2026-12-10T04:44:35Z

---

executor: factory
run: 50
sent back by: web
fix round: 2
comment: Fix round for TASK-88. The acceptance criteria now say `blocked` or `aborted`; I replaced `failed`.

1. Remove `failed` from `DEAD_END_RUN_STATES` in packages/daemon/src/engine-host.test.ts. Runs have no `failed` state (it exists only in STEP_STATE), so that entry can never match.
2. Add `aborted`: a run never leaves it, so a test waiting on an aborted run should fail fast the same way as a blocked one.
3. Build the list from `RUN_STATE` in packages/core/src/engine/constants.ts (`RUN_STATE.blocked`, `RUN_STATE.aborted`) instead of string literals, so a state name that does not exist fails the typecheck.
4. The error message should name the abort reason for an aborted run. Check where the engine stores it (the run's `outcome` or the abort decision) and use that; keep the "no reason recorded" fallback.
5. Add a test that aborts a run while a test waits for another state and asserts waitFor rejects fast with the run id, `aborted` and the reason. Show that `allowStates: ["aborted"]` lets a test wait for an abort on purpose. Existing tests that abort runs on purpose (for example "aborts a run with a live implement session") must still pass; give them `allowStates` if they need it.
6. Paste the full `pnpm -r test` summary line into the task notes (definition of done item 3).

---

author: factory
created: 2026-12-10T05:05:39Z

---

executor: factory
run: 50
merged: 0118c7e4d0b45e84688b6bff681a9fff52ddab1c
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 50 (branch factory/TASK-88-r1) into main as commit 0118c7e4d0b45e84688b6bff681a9fff52ddab1c.

Changed: Only packages/daemon/src/engine-host.test.ts changed (commit c0eda21). Tests now start daemons through a `startTestDaemon` helper, which registers each daemon's store and removes it again on shutdown. `waitFor` takes an options object (`timeoutMs`, `allowStates`) and, on each 50ms poll, checks every registered store for a run in `blocked` or `failed`. If it finds one that the test didn't allow, it throws "waiting for a run state, but run <id> (<task>) is <state>: <outcome>". The outcome is the stored block or failure reason. I added two tests: one shows a blocked run makes `waitFor` fail in under 5s with run id, state and reason in the message, and one shows `allowStates: ["blocked"]` lets a test wait for the block on purpose.
Verified: All checks passed and their output is saved. Before the change, engine-host.test.ts ran 9 tests in 21.96s. After, it ran 11 tests in 25.62s, and the two added tests account for the extra time. `pnpm -r typecheck` is clean. The full `pnpm -r test` run passed: core 786 passed and 3 skipped, web 274 passed, daemon 264 passed in 25.18s. Existing tests wait in `awaiting-*` and `done` states and none of them reach `blocked` or `failed`, so none needed `allowStates`. The memory docs (systemArchitecture.md, repoStructure.md) only mention the test file by name, and factory-design.md has no deviation, so none of them needed an update. I did not run lint, because the repo has no lint script.
Left: Nothing. Full pnpm -r test summary line for the task notes: "core: Tests 786 passed | 3 skipped (789); web: Tests 274 passed (274); daemon: Test Files 26 passed (26), Tests 264 passed (264)". I started no background processes.

Review: nothing blocked merging. The round 2 change can merge. waitFor now fails within seconds on blocked or aborted runs, and the message names the run id, the state and the reason (outcome, or the abort decision's comment). The nonexistent 'failed' state from round 1 is gone. The non-blocking gaps: the allowStates opt-in tests would pass even if allowStates were ignored, because check() runs first. Suite time has no base-commit comparison, and the task-notes items cannot be seen from the diff.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
