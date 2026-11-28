---
id: TASK-8
title: Project watcher and trigger
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:32:43Z'
labels:
  - m1
  - watcher
dependencies:
  - TASK-3
  - TASK-4
  - TASK-5
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/backlog-md-facts.md
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Backlog.md has no events, so factory diffs task-list snapshots from backlog task list --json --watch per project to see status and assignee changes, including changes made while factoryd was down (design sections 3 and 5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 One watch child per enabled project, restarted with backoff if it exits
- [ ] #2 Each emission is diffed against the stored snapshot into created, removed, statusChanged and assigneeChanged events keyed by task id
- [ ] #3 On startup the first emission is diffed against the stored snapshot
- [ ] #4 Trigger rule (assignee and ready status from factory.yml) queues a run unless the task already has an open run
- [ ] #5 Tests cover diffing, rename of a task file with the same id, restart reconciliation and the trigger rule
- [ ] #6 Projects added or removed in the config start or stop their watch children at runtime
- [ ] #7 The trigger evaluates current task state at startup and when a project is added, so a task already ready and assigned to @factory is picked up
- [ ] #8 Edits factory itself made are recognised and do not re-trigger
- [ ] #9 Tasks whose Backlog dependencies are not all done are not started; the board shows why
- [ ] #10 A task in the active status assigned to @factory with no factory run is not picked up and is reported as a warning
- [ ] #11 After a run is aborted or blocked, a new run starts only when the task newly enters the ready status with the trigger assignee
- [ ] #12 While a project's main checkout is not on its base branch, no new runs start for it and the board shows a warning naming the branch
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
