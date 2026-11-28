# Task state

## Current goal
Finish milestone m1: an `@factory` task in a watched project goes from queued run to a
commit on its run branch and the task in Pending Review.

## Current mode
ACT. TASK-1 to TASK-10, TASK-25, TASK-26, TASK-28 and TASK-32 are Done and merged on main.
TASK-27 (restart recovery and first live run) is the last m1 task; waiting for the
user's go.

## Current status
- Implemented and verified on main: config, store, git worktrees, backlog adapter,
  session runner (titles sessions via /rename, disables auto memory, abort signal),
  watcher and trigger, run engine (claim, worktree, prepare, implement with guard
  and notes, hand-off to review), agent guard, dev server lifecycle (not used by a
  verifier yet) in packages/core; factoryd starts and drives the engine. See
  systemArchitecture.md.
- Tests on main: core 152 passed + 2 skipped (opt-in live runner tests,
  FACTORY_LIVE_TESTS=1), daemon 23, web 1; build and typecheck clean.
- Concurrency stays 1 until after the Studio pilot (projectScope.md).
- Not yet exercised: a real Claude session through the engine, a SIGKILL restart.
- Known gaps: a crash inside createRunWorktree before its path is saved blocks the
  rerun; global budgets/models are read once at factoryd start; the backlog check
  runs only after a successful session; node:sqlite ExperimentalWarning on every CLI
  command.
- Studio's main checkout was on branch task18-1-entity-field-tools when last checked.

## Next steps
1. TASK-27 (approved: Haiku for the restart test, Sonnet only for the final
   demonstration run on a scratch repo; user confirms the vsagent display). Not
   started; waiting for the user to say go, since it runs a real factoryd.

## Action log
- 2026-11-28: TASK-26 merged (briefs A f2176b0, B 2bc8181) and closed; factoryd now drives the engine.
- 2026-11-28: TASK-10/25/28/32 merged and closed (main 0d9d588 and the state commit after it).
- 2026-11-28: TASK-7/8/9 merged and closed; factoryd wired to WatcherManager (ee917da).
- 2026-11-28: TASK-3/4/5/6 merged and closed.
- 2026-11-28: TASK-1 scaffold and TASK-2 spike closed.
- 2026-11-27: research, design, backlog created; Studio renamed.
