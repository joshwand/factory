---
id: TASK-10
title: 'Engine v1: run state machine and persistence'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T09:04:27Z'
labels:
  - m1
  - engine
dependencies:
  - TASK-6
  - TASK-7
  - TASK-8
  - TASK-9
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First engine slice: a queued run moves through its states with every transition persisted before acting. Uses a fake runner so it can be built and tested before real sessions (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A queued run moves through claimed, worktree, implement and awaiting-human, persisting each transition before acting
- [x] #2 Claim sets the active status and adds the executor/run/starting comment through the backlog adapter
- [x] #3 Errors and limit hits move the run to blocked with a task comment
- [x] #4 Tests with the fake runner cover the happy path, an error, a limit hit and an interrupted step
- [x] #5 Until the run queue task lands, the engine runs one run at a time
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged to main as 3696ae6 (branch commit cb31f87), with the expected index.ts conflict resolved by keeping every export line.
Orchestrator changes after review: f9dd9e1 makes a resumed run whose implement step is already done skip the session and repeat only the hand-off (before, a crash between implement finishing and awaiting-human reran and re-billed the whole session), with a test; ff test change in the next commit moves the budget-spent test to an interrupted implement step, since it had relied on rerunning a finished one.
Evidence: #1 happy-path test asserts state, step and event order and that each transition is persisted before the step acts. #2 claim test asserts setStatus(active) then the executor/run/starting comment. #3 tests for a thrown error, four limit results, an error result, a failed claim write and spent budget all end blocked with a comment. #4 fake-runner tests: happy path, error, limit hits, interrupted implement resumed with its session id and note, attempt cap. #5 serial test: three runs oldest first, fake runner never sees more than one active call.
Known gaps: stop() waits for the current step (the runner input has no abort signal; restart handling is TASK-27); a crash inside createRunWorktree before the path is saved blocks the rerun. Not wired into factoryd; no prepare step or guard wiring (TASK-26).
DoD: systemArchitecture.md has an Engine entry, repoStructure.md lists engine/. Design section 6 matches; no design change needed.
Tests on main after all four merges: core "Test Files  15 passed | 1 skipped (16)" / "Tests  135 passed | 2 skipped (137)"; daemon "Tests  21 passed (21)"; web "Tests  1 passed (1)". pnpm -r build and pnpm typecheck clean.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T08:57:18Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 5ca0e008-77c9-4fa3-a846-6c49fcb7aae3
starting: user approved parallel batch TASK-10/25/28/32 2026-11-28

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added RunEngine in packages/core/src/engine/: queued runs go claimed, worktree, implement, awaiting-human one at a time, with every run state and step row persisted before the step acts. Claim sets the active status and posts the provenance comment; errors, limits and spent budgets block the run with a task comment; interrupted implement steps resume their session with a note, and a finished implement is never rerun. 15 fake-runner tests with a real store and real git. Not yet started by factoryd (TASK-26/27).
<!-- SECTION:FINAL_SUMMARY:END -->
