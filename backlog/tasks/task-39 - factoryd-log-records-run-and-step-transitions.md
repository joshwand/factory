---
id: TASK-39
title: factoryd log records run and step transitions
status: Done
assignee:
  - '@factory'
created_date: '2026-11-29T07:31:09Z'
updated_date: '2026-12-03T05:50:11Z'
labels:
  - m2
  - daemon
dependencies:
  - TASK-10
references:
  - /Users/josh/.factory/runs/1/evidence/evidence.md
priority: high
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the first dogfood run (TASK-38) factoryd's log showed only startup; every run and step transition went to the store's events table alone, so a watcher on the log saw nothing for 30 minutes after the run had finished. The log should be enough to follow a run without querying state.db.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each run state change and each step start and end is logged with project, task ID, run ID and, for agent steps, session ID, model, turns and cost
- [x] #2 Blocked runs and step errors are logged at warn or error level with the reason
- [x] #3 A test covers the log lines for one run going from queued to awaiting-human
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 6 verification plan

### Approach
Add an optional structured `logger` (info/warn/error with fields) to `RunEngineOptions` in core. The engine logs from `setRunState` (run transitions), `step` (step start/end, reading metrics from the step row) and `block` (warn/error with reason). The daemon's `createEngine` passes its `Logger`. The existing `log` callback stays.

### Acceptance criteria
1. Run and step transitions are logged with project, task ID, run ID and, for agent steps, session ID, model, turns and cost. A new engine test captures log calls for a run and asserts those fields on state-change, step-start and step-end lines. The agent step has sessionId, model, turns and costUsd. Non-agent steps do not.
2. Blocked runs and step errors are logged at warn or error level with the reason. Tests cover a failing prepare command (step failed at error with the reason, run blocked at warn with the reason) and a block from an agent session failure.
3. A test asserts the exact ordered log lines for one run from queued to awaiting-human.

### Edge cases
- An interrupted step on engine stop is logged at info, not as an error, and the run is not logged as blocked. This was implemented but not given its own test.
- An asked step (operator question) ends the step as asked and the run goes to awaiting-human. This is covered by the existing engine tests, not by a new log assertion.
- A resume after a reply (awaiting-human to implement) is logged by `setRunState`.
- With no logger supplied, the engine behaves as before and the existing tests are unchanged.
- An engine-host test with a recording Logger checks that lines reach the daemon logger.

### Regressions to re-check
- The full core engine tests, the daemon tests, and the typecheck of core and daemon, then `pnpm -r test` once at the end.
- The existing `log` callback diagnostics (failed comment writes) still reach the warn log.

### Definition of done
1. Read systemArchitecture.md and repoStructure.md. Update the logging statement in systemArchitecture.md. Record that repoStructure.md needs no change.
2. Check factory-design.md for logging text. None conflicts, so no update.
3. Run the narrow tests first (vitest on engine and engine-host), then `pnpm -r test`, and paste the summary line.

### Changes from the saved plan
- The first test's cost assertion was dropped. The fake runner does not write cost into the step row, so the cost and turns fields are covered by a separate test that calls `recordSessionMetrics`.
- The daemon test asserts `model` on the implement step end line instead of `sessionId`, for the same reason.
- `pnpm --filter @factory/core build` was needed before the daemon typecheck, because it reads core's `dist`.

<!-- factory:end run 6 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session d38a91db-8564-49a9-8f0f-7d42c5a795f3:
Changed: The run engine now writes a structured line to the factoryd log for every run state change, every step start and end, every failed step and every blocked run. The change is committed as ca8344b. Core `RunEngine` has a new optional `logger` option, and the daemon's `createEngine` passes it factoryd's logger. The old `log` callback is unchanged. Every line carries project slug, taskId and runId. Step lines add session ID, model, turns, cost and duration once the step row has them. A failed step logs at error level with `error`. A blocked run logs at warn level with `reason`. I updated the logging paragraph in `_memory/basicTruths/systemArchitecture.md`.
Verified: New engine tests in `engine.test.ts` (68 pass, `narrow-tests-core.log`):
- The exact ordered log sequence for one run going from queued to awaiting-human, with the project, task and run fields on every line and session ID and model on the implement end line.
- The turns and cost fields on an agent step's end line.
- A failed prepare step: error-level `step failed` and warn-level `run blocked`, both with the reason.
- An agent session failure: warn-level `run blocked` with the reason.

A new daemon test in `engine-host.test.ts` (4 pass, `narrow-tests-daemon.log`) checks that the lines reach the daemon's logger. `pnpm typecheck` is clean (`typecheck.log`). The full `pnpm -r test` run passes once: core 234 passed and 2 skipped, daemon 114 passed, web passed (`full-test.log`). The core and daemon summary lines are "Tests 234 passed | 2 skipped (236)" and "Tests 114 passed (114)".
Left: Three gaps:
- The test fake runner does not record cost or turns on the step row, so the turns and cost fields are tested with an explicit `recordSessionMetrics` call. I did not run this against a real SDK session.
- The step-start line for an agent step has no session ID, model or turns yet, because those are only known once the session runs. The end line carries them.
- `repoStructure.md` needed no change because no files or modules were added. `factory-design.md` has no logging text to reconcile, so I made no change there.
Evidence: /Users/josh/.factory/runs/6/evidence/verification-plan.md: the plan saved before any edits
/Users/josh/.factory/runs/6/evidence/narrow-tests-core.log: engine.test.ts run, 68 passed including the 4 new transition-log tests
/Users/josh/.factory/runs/6/evidence/narrow-tests-daemon.log: engine-host.test.ts run, 4 passed including the new log wiring test
/Users/josh/.factory/runs/6/evidence/typecheck.log: pnpm typecheck for all packages, clean
/Users/josh/.factory/runs/6/evidence/full-test.log: full pnpm -r test run, all packages pass
Plan file: saved before the first commit

Evidence (live demo, 2026-12-01):
I ran the fix (ca8344b) and main (ae88d14) as two factoryd instances, each with its own home and claude-haiku-4-5, on scratch projects. One project has a task that makes the agent ask the operator. The other has a setup command that exits 3. Full write-up: [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-39/live-demo.md).

| Item | Result | How it was shown | Artifact |
|---|---|---|---|
| AC #1 run state changes and step start/end logged with project, task ID, run ID, and for agent steps session ID, model, turns and cost | shown | Real run from queued to awaiting-human and on through a reply. Every transition and step has a line. The implement end line's session ID, model, turns, cost and duration match the steps row in state.db exactly. | [after-factoryd.log.txt](../../_memory/knowledgeBase/evidence/TASK-39/after-factoryd.log.txt), [after-steps-table.txt](../../_memory/knowledgeBase/evidence/TASK-39/after-steps-table.txt) |
| AC #2 blocked runs and step errors at warn or error with the reason | shown for a failed prepare step; agent-session block covered only by unit test | ERROR `step failed` with `error`, then WARN `run blocked` with `reason`, from a real failing setup command | same log, run 2 |
| AC #3 test covers one run from queued to awaiting-human | shown | The test asserts the same 13-line ordered sequence the live run produced; 4 transition-log tests pass on ca8344b | [unit-tests-ca8344b.txt](../../_memory/knowledgeBase/evidence/TASK-39/unit-tests-ca8344b.txt) |
| Before the fix | shown | Same scenario on main: the log has startup and shutdown lines only, 0 run state change lines; transitions exist only in the events table | [before-factoryd.log.txt](../../_memory/knowledgeBase/evidence/TASK-39/before-factoryd.log.txt), [before-events-table.txt](../../_memory/knowledgeBase/evidence/TASK-39/before-events-table.txt) |

Found during the demo:
1. Turns and cost look cumulative across a resumed session. Step 4 ended at 7 turns and $0.073, and step 8 on the same session at 11 turns and $0.119. TASK-33 showed the same pattern. The log repeats the database faithfully, so this belongs with TASK-49 (turn counting), not this task.
2. The `run blocked` line has `step` but no `stepId`, and the failed-step line uses the key `error` while the blocked line uses `reason`. Minor.

Not shown live: a block from an agent session failure, and a step interrupted at shutdown.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-01T23:14:54Z

---

executor: factory 83c026f
run: 6
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The run engine now logs every run state change, step start and end, failed step (error level) and blocked run (warn level) to the factoryd log, each with project, task ID and run ID, plus session ID, model, turns, cost and duration on agent step end lines. Reviewed by Josh; merged as e5c4f85. The branch was 60 commits behind main, so the merge resolved conflicts in systemArchitecture.md (kept main's detach/restart text and added the logging sentence) and engine.test.ts (the queued-to-awaiting-human sequence now includes the verify, review and evidence steps that landed on main since). pnpm -r test after merging to main: web 185 passed; core 477 passed | 3 skipped; daemon 165 passed. pnpm -r typecheck clean. Open from the live demo: turns and cost look cumulative across a resumed session; the run blocked line lacks stepId and uses reason where step failed uses error.
<!-- SECTION:FINAL_SUMMARY:END -->
