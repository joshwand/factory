---
id: TASK-44
title: factoryd fails to watch a project when started outside a .tool-versions folder
status: To Do
assignee: []
created_date: '2026-12-01T07:40:18Z'
labels:
  - m2
  - watcher
dependencies: []
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen in the TASK-33 live demo (2026-11-30): factoryd started with FACTORY_HOME=/tmp/task33-home from a folder without a `.tool-versions` file never queued a run. The project's watcher child exited 126 with "No version is set for command backlog" (asdf), and the message sat in `projects.last_error`. Restarting factoryd with `ASDF_NODEJS_VERSION=25.2.1` exported fixed it.

The code already tries to avoid this: `resolveBacklogExecutable` in packages/core/src/backlog/exec.ts prefers the `backlog` next to `process.execPath` (it exists: ~/.asdf/installs/nodejs/25.2.1/bin/backlog, a symlink to backlog.md's cli.js), and `backlogEnv` sets `ASDF_NODEJS_VERSION` to `process.versions.node`; the watcher spawns with both (packages/core/src/watcher/project-watcher.ts spawnChild). The cause is not confirmed: find out which path still hits an asdf shim (for example the cli.js shebang resolving `node` through the shim, or the fallback to `backlog` on PATH) and fix it. Also check the engine's other children (worktree setup commands, git) under the same conditions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Reproduced: factoryd started from a folder without .tool-versions and without ASDF_NODEJS_VERSION exported, with the cause identified
- [ ] #2 After the fix the same start watches the project and queues a run for a triggered task
- [ ] #3 A test covers the fixed resolution or environment
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
