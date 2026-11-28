---
id: TASK-9
title: factoryd process and factory CLI
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T08:22:49Z'
labels:
  - m1
  - daemon
dependencies:
  - TASK-3
  - TASK-4
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 9000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory runs as one long-lived local process with a small CLI to start it and manage projects (design section 3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 factory stop signals the recorded pid after confirming the process command line
- [x] #2 factory projects add|list|remove edit the global config; factoryd picks up changes without restart
- [x] #3 Logs go to FACTORY_HOME/logs/factoryd.log
- [x] #4 Tests cover the instance lock, stale pidfile recovery and projects commands
- [x] #5 factory start runs factoryd in the foreground, writes FACTORY_HOME/factoryd.json with pid and version (port is added by the HTTP API task), and refuses to start while a live instance holds it
- [x] #6 SIGTERM and SIGINT abort running queries, mark their steps interrupted, stop dev servers and watch children, then exit
- [x] #7 On startup, recorded claude child pids that are still alive are stopped after confirming their command line
- [x] #8 factory worktrees prune calls the git module's pruneRunWorktrees with runs from the store and a configured max age
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Sonnet subagent, branch worktree-agent-aec66c32d985a1923 (8c9fb04), merged as 3d86429. Verified on main: daemon 19 tests pass; orchestrator ran the built CLI against a temp FACTORY_HOME: start, second start refused ("factoryd is already running (pid 65189 ... version fbebd5c)"), projects add/list, stop ("factoryd stopped"), process exited, config.yml correct.
yaml added to daemon dependencies (allowed exception). factoryd.json omits port until the HTTP API task.
Open: AC2 runtime pickup is implemented as a config watcher event; wiring it to the watcher manager follows TASK-8. Follow-up noted: every CLI command prints the node:sqlite ExperimentalWarning.

[301b3d17-c2f8-4862-b67e-c7e7e545eb42] AC2 closed: factoryd syncs the WatcherManager from config.yml at start and on change (ee917da, projects-sync.ts, 2 tests); verified end to end. Final on main: daemon 21 tests, core 99 + 1 skipped, web 1.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T07:32:43Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 301b3d17-c2f8-4862-b67e-c7e7e545eb42
starting: user approved parallel batch TASK-7/8/9 2026-11-28

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
factory CLI (start, stop, projects add/list/remove, worktrees prune) and factoryd lifecycle: single-instance lock with stale recovery, graceful SIGTERM shutdown that interrupts running steps, startup cleanup of orphaned SDK claude children by pid and command line, config.yml editing that keeps comments, runtime project sync into the watchers, file logging. 21 tests and a real CLI run.
<!-- SECTION:FINAL_SUMMARY:END -->
