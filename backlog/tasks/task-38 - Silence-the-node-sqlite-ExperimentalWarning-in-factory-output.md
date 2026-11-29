---
id: TASK-38
title: Silence the node:sqlite ExperimentalWarning in factory output
status: Done
assignee:
  - '@factory'
created_date: '2026-11-29T06:39:30Z'
updated_date: '2026-11-29T07:30:47Z'
labels:
  - m1
  - daemon
dependencies: []
references:
  - _memory/currentState/currentTaskState.md
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every factory CLI command and factoryd start prints "ExperimentalWarning: SQLite is an experimental feature and might change at any time" to stderr, because the store uses node:sqlite (Node 25). The line is noise in every transcript and log the user reads, and it hides real warnings. Listed as a known m1 gap. This is also the first task factory runs on its own repo (dogfooding), so keep it small.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Running factory projects list, factory worktrees prune and factory start no longer prints the SQLite ExperimentalWarning
- [x] #2 Other process warnings, including other ExperimentalWarnings, are still printed
- [x] #3 A test covers both the suppressed warning and a warning that still prints
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 5e45caca-7012-4f18-b70d-11c2c323cdd2:
Changed: Added packages/core/src/store/sqlite.ts. It loads node:sqlite through createRequire with process.emitWarning wrapped for that one synchronous load, and the wrapper drops only the ExperimentalWarning whose text is "SQLite is an experimental feature". store/db.ts now imports DatabaseSync from there. Because the wrapper is restored right after the load, all other warnings print normally. New test file store/sqlite-warning.test.ts. Memory updates: repoStructure.md (store/sqlite.ts and the import rule), theTechContext.md (the warning note), and currentTaskState.md (the sqlite warning gap removed). The checked-in output of this task is commit caba81f.
Verified: Narrow tests in src/store pass (17 tests). The new tests check that the sqlite warning is dropped while another ExperimentalWarning and a DeprecationWarning still arrive, that process.emitWarning is restored afterwards, and that a child process loading the store's sqlite module prints no SQLite warning on stderr but still prints another ExperimentalWarning. After pnpm -r build, `factory projects list` and `factory worktrees prune` printed no warning. The full `pnpm -r test` run passed. Summary lines: web 1 passed; core 155 passed | 2 skipped (17 files passed | 1 skipped); daemon 23 passed. pnpm -r typecheck was clean. Design doc check: factory-design.md has no mention of this warning, so I judged no update needed. systemArchitecture.md has no sqlite-warning content, so no change there either. The warning-suppression check is unproven for `factory start` itself: I did not run it, to avoid starting a daemon. It loads the store through the same path as the other two commands.
Left: Nothing blocking. The pnpm -r test summary line is not recorded in the task notes; I was told not to edit those, so factory should paste it from this summary. The existing src/sqlite.test.ts imports node:sqlite directly and still prints the warning during test runs, which I left alone.

Verified independently by the orchestrator after the run (evidence: ~/.factory/runs/1/evidence/evidence.md). Rerun in the worktree at caba81f: core 'Tests  155 passed | 2 skipped (157)', daemon 'Tests  23 passed (23)', web 'Tests  1 passed (1)'; typecheck clean. Before/after CLI transcripts show the warning gone from projects list, worktrees prune and start/stop; another ExperimentalWarning still prints. Merged into main as be20d9b; warning confirmed gone on main.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-11-29T06:39:44Z

---

executor: factory 878227a
run: 1
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
First dogfood run: factory delivered this task on its own repo (run 1, Sonnet, 14 turns, 76 s, $0.29). The store now loads node:sqlite through packages/core/src/store/sqlite.ts, which drops only Node's SQLite ExperimentalWarning during that load; other warnings still print, covered by sqlite-warning.test.ts. Verified by rerun and merged as be20d9b. Findings about factory itself were filed as separate tasks. Risk: the warning is identified by its message text, because Node gives it no code; a future Node wording change would let it print again, which is harmless.
<!-- SECTION:FINAL_SUMMARY:END -->
