# Task state

## Current goal
Finish milestone m1: an `@factory` task in a watched project goes from queued run to a
commit on its run branch and the task in Pending Review.

## Current mode
ACT. TASK-1 to TASK-9 are Done and merged on main (last commit 7209150). Waiting on the
user's go-ahead for the next batch.

## Current status
- Implemented and verified on main: config, store, git worktrees, backlog adapter,
  session runner, watcher and trigger (packages/core); factoryd and the factory CLI
  with project sync (packages/daemon). Behavior is described in
  `_memory/basicTruths/systemArchitecture.md`.
- Tests on main: core 99 passed + 1 skipped (opt-in live runner test,
  FACTORY_LIVE_TESTS=1), daemon 21, web 1; pnpm -r build and pnpm typecheck clean.
- End to end (script /tmp/factory-bootstrap/e2e-trigger.sh, not in the repo): factoryd
  against a temp project queues a run for a task created in Up Next with -a @factory and
  ignores an unassigned one. No engine consumes queued runs yet.
- Decisions recorded in `_memory/basicTruths/projectScope.md`: merge in a temporary
  worktree with fast-forward, main checkout stays on main; setting sources project+user;
  auto memory disabled for factory sessions (implementation in TASK-32); auto_commit
  allowed with a warning; concurrency 1 until the user decides.
- Taskwright hook blocks were removed from .git/hooks/pre-commit and post-checkout
  (user chose this); `.taskwright/` is gitignored. The extension may reinstall them.
- Known small gaps: a project's own factory.yml change is only picked up on the next
  config.yml change or restart; every CLI command prints the node:sqlite
  ExperimentalWarning.
- Studio is at ../drama-studio (renamed 2026-11-28); its main checkout was on branch
  task18-1-entity-field-tools, not main, when last checked.

## Next steps
1. Proposed to the user, awaiting approval: parallel Sonnet agents for TASK-10 (engine
   state machine), TASK-25 (agent guardrails), TASK-28 (dev server lifecycle) and
   TASK-32 (session title and auto memory).
2. Then TASK-26 (worktree preparation and implement step) and TASK-27 (restart resume
   and first live run), which complete m1.

## Action log
- 2026-11-28: TASK-7/8/9 merged and closed; factoryd wired to WatcherManager (ee917da).
- 2026-11-28: TASK-3/4/5/6 merged and closed.
- 2026-11-28: TASK-1 scaffold and TASK-2 spike closed.
- 2026-11-27: research, design, backlog created; Studio renamed.
