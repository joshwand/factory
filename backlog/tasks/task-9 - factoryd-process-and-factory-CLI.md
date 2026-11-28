---
id: TASK-9
title: factoryd process and factory CLI
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:32:43Z'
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
- [ ] #1 factory stop signals the recorded pid after confirming the process command line
- [ ] #2 factory projects add|list|remove edit the global config; factoryd picks up changes without restart
- [ ] #3 Logs go to FACTORY_HOME/logs/factoryd.log
- [ ] #4 Tests cover the instance lock, stale pidfile recovery and projects commands
- [ ] #5 factory start runs factoryd in the foreground, writes FACTORY_HOME/factoryd.json with pid and version (port is added by the HTTP API task), and refuses to start while a live instance holds it
- [ ] #6 SIGTERM and SIGINT abort running queries, mark their steps interrupted, stop dev servers and watch children, then exit
- [ ] #7 On startup, recorded claude child pids that are still alive are stopped after confirming their command line
- [ ] #8 factory worktrees prune calls the git module's pruneRunWorktrees with runs from the store and a configured max age
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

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
