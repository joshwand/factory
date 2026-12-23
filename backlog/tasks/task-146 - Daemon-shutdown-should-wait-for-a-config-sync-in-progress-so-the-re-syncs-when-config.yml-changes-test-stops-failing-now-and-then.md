---
id: TASK-146
title: >-
  Daemon shutdown should wait for a config sync in progress, so the "re-syncs
  when config.yml changes" test stops failing now and then
status: To Do
assignee: []
created_date: '2026-12-23T06:35:51Z'
labels: []
dependencies: []
references:
  - packages/daemon/src/projects-sync.test.ts
  - packages/daemon/src/factoryd.ts
  - TASK-89
type: bug
ordinal: 149000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The test "factoryd project syncing > re-syncs when config.yml changes" in packages/daemon/src/projects-sync.test.ts fails now and then in full test runs and passes when rerun alone. It has failed in several factory runs, including TASK-143 run 1, and once in 3 full runs while testing TASK-89, with `ENOTEMPTY: directory not empty, rmdir` on its temporary folder. Each failure can cost a base-commit test rerun or a fix round. TASK-89 runs the daemon tests beside the core tests, which adds load and may make it fail more often.

Likely cause, from reading the code and not proven: the config subscriber in packages/daemon/src/factoryd.ts starts `syncProjects` without keeping its promise, and shutdown does not wait for it. The test then deletes the folder while something is still writing there. If so, a real factoryd can also close its store while a sync is running.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The cause of the ENOTEMPTY failure is shown by a reproduction and recorded in the task notes
- [ ] #2 After factoryd shutdown resolves, no project sync started by a config change is still running or writing to the store or factory home
- [ ] #3 A test covers shutdown during a project sync and fails without the fix
- [ ] #4 The projects-sync test file passes 20 times in a row while the full core suite runs beside it
- [ ] #5 The fix does not rely on retrying the folder delete or on raising a timeout
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
