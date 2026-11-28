# Task state

## Current goal
Finish milestone m1: an `@factory` task in a watched project goes from queued run to a
commit on its run branch and the task in Pending Review.

## Current mode
ACT. TASK-1 to TASK-10, TASK-25, TASK-28 and TASK-32 are Done and merged on main.
Waiting on the user's go-ahead for TASK-26 and TASK-27, which finish m1.

## Current status
- Implemented and verified on main: config, store, git worktrees, backlog adapter,
  session runner (now titles sessions via /rename and disables auto memory), watcher
  and trigger, run engine (fake-runner tested, not started by factoryd), agent guard
  (not wired), dev server lifecycle (not used by a verifier yet) in packages/core;
  factoryd and CLI in packages/daemon. See systemArchitecture.md.
- Tests on main: core 135 passed + 2 skipped (opt-in live runner tests,
  FACTORY_LIVE_TESTS=1), daemon 21, web 1; build and typecheck clean.
- Decisions as before in projectScope.md; concurrency still 1 and undecided.
- Known gaps: engine stop() cannot abort a running session (runner has no abort
  input); a crash inside createRunWorktree before its path is saved blocks the rerun;
  a project's factory.yml change is only picked up on config.yml change or restart;
  node:sqlite ExperimentalWarning on every CLI command; config loader exposes only
  backlogConfigPath, so TASK-26 must derive the worktree-relative backlog folder for
  the guard.
- Studio's main checkout was on branch task18-1-entity-field-tools when last checked.

## Next steps
1. TASK-26 approved as two sequential Sonnet briefs: A (engine: prepare step, full
   implement prompt, notes with session id, guard wiring, backlogDir on the loaded
   project) is running; B (start the engine from factoryd and kick it on queued runs)
   follows after A merges.
2. TASK-27 approved after TASK-26: live spend is Haiku for the restart test and Sonnet
   only for the final demonstration run on a scratch repo; the user confirms the
   vsagent display.

## Action log
- 2026-11-28: TASK-10/25/28/32 merged and closed (main 0d9d588 and the state commit after it).
- 2026-11-28: TASK-7/8/9 merged and closed; factoryd wired to WatcherManager (ee917da).
- 2026-11-28: TASK-3/4/5/6 merged and closed.
- 2026-11-28: TASK-1 scaffold and TASK-2 spike closed.
- 2026-11-27: research, design, backlog created; Studio renamed.
