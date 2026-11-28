# Task state

## Current goal
Finish milestone m1: an `@factory` task in a watched project goes from queued run to a
commit on its run branch and the task in Pending Review.

## Current mode
ACT. Milestone m1 is complete: TASK-1 to TASK-10, TASK-25 to TASK-28 and TASK-32 are
Done and merged on main. Nothing in progress; m2 not started (needs the user's go).

## Current status
- factoryd drives the engine end to end; proven live on a scratch repo (TASK-27):
  four tasks to Pending Review, SIGKILL restart recovery, vsagent display confirmed.
- Tests on main: core 152 passed + 2 skipped (opt-in live runner tests,
  FACTORY_LIVE_TESTS=1), daemon 23, web 1; build and typecheck clean.
- Concurrency stays 1 until after the Studio pilot (projectScope.md).
- Known gaps: a crash inside createRunWorktree before its path is saved blocks the
  rerun; global budgets/models are read once at factoryd start; the backlog check
  runs only after a successful session; a killed step's cost is not recorded; node:sqlite ExperimentalWarning on every CLI
  command.
- Studio's main checkout was on branch task18-1-entity-field-tools when last checked.

## Next steps
1. Propose the m2 batch to the user (verify, review, fix loop, evidence) and the
   small fixes listed under known gaps.

## Action log
- 2026-11-28: TASK-27 live runs and restart tests passed; user confirmed vsagent; m1 complete.
- 2026-11-28: TASK-26 merged (briefs A f2176b0, B 2bc8181) and closed; factoryd now drives the engine.
- 2026-11-28: TASK-10/25/28/32 merged and closed (main 0d9d588 and the state commit after it).
- 2026-11-28: TASK-7/8/9 merged and closed; factoryd wired to WatcherManager (ee917da).
- 2026-11-28: TASK-3/4/5/6 merged and closed.
- 2026-11-28: TASK-1 scaffold and TASK-2 spike closed.
- 2026-11-27: research, design, backlog created; Studio renamed.
