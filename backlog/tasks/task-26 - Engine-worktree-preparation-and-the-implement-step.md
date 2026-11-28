---
id: TASK-26
title: 'Engine: worktree preparation and the implement step'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:24Z'
updated_date: '2026-11-28T09:17:40Z'
labels:
  - m1
  - engine
dependencies:
  - TASK-10
  - TASK-25
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 26000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second engine slice: real sessions. A fresh worktree has no dependencies or untracked config, so it must be prepared before the agent runs, then the implement session runs with the task content (design sections 4 and 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After the worktree is created, configured files are copied from the main checkout and setup commands run in the worktree, with output recorded; a failing setup blocks the run
- [x] #2 Implement prompt includes description, acceptance criteria, definition of done and references; the agent's structured summary is appended to notes prefixed with the session id
- [x] #3 Until verify and review exist, a finished implement step moves the task to the review status
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Done as two Sonnet briefs. Brief A (engine) merged as f2176b0 (branch 32b71fe); orchestrator fix fb3b4b2 keeps absolute log paths out of setup block reasons (task comments). Brief B (factoryd wiring plus runner abort signal) merged as 2bc8181 (branch 5dcb8b7).
Evidence: #1 engine tests: copyFiles copied and setup output logged under <home>/runs/<run>/prepare/NN-setup.log; failing setup, setup timeout, missing copy file and an entry outside the checkout all block, naming the command or entry. #2 tests: prompt contains description, acceptance criteria, definition of done and references; notes get 'Session <id>:' with Changed/Verified/Left; a missing structured output still hands off with a fallback note. #3 implement hands the task to the review status (existing test, kept), now also end to end in daemon engine-host.test.ts where the real watcher queues a run in a temp project with the real backlog CLI and a fake runner, and it reaches awaiting-human.
Also delivered: guard hook on the implement step and the post-step backlog check (revert plus comment, block if not revertible); LoadedProject.backlogDir; SessionRunInput.signal with exitSubtype factory_aborted; engine stop() aborts and leaves the step interrupted; a daemon test shuts factoryd down mid-implement and a second factoryd resumes (implement steps interrupted, done).
Not verified here: a real Claude session through the engine and a SIGKILL restart; both are TASK-27. Gaps: global budgets/models read once at start; the backlog check runs only after a successful session.
DoD: systemArchitecture.md Engine, Session runner and new Engine host entries updated; repoStructure.md unchanged (no new folders; engine-host.ts is a daemon file under the existing listing). Design section 6 matches; no design change.
Tests on main: core "Test Files  16 passed | 1 skipped (17)" / "Tests  152 passed | 2 skipped (154)"; daemon "Test Files  8 passed (8)" / "Tests  23 passed (23)"; web "Tests  1 passed (1)". pnpm -r build and pnpm typecheck clean.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T09:08:16Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagents in isolated worktrees (brief A engine, brief B factoryd wiring)
session: 5ca0e008-77c9-4fa3-a846-6c49fcb7aae3
starting: user approved TASK-26 as two sequential briefs 2026-11-28

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The engine now prepares each run's worktree (copies configured files, runs setup commands with logged output, blocks on failure), runs the implement session with the full task content and the guard hook, reverts any task-file edits afterwards, appends the agent's structured summary to the task notes under its session id, and hands the task to review. factoryd builds and starts the engine after orphan cleanup and project sync, kicks it when the trigger queues a run, and on shutdown aborts the running session so the step stays interrupted and resumes on the next start. Verified with fake-runner tests and a daemon end-to-end test; real sessions and a SIGKILL restart are left for TASK-27.
<!-- SECTION:FINAL_SUMMARY:END -->
