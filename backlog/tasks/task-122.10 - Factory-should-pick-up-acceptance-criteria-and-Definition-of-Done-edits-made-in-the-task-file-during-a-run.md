---
id: TASK-122.10
title: >-
  Factory should pick up acceptance criteria and Definition of Done edits made
  in the task file during a run
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:36Z'
updated_date: '2026-12-14T02:49:23Z'
labels:
  - engine
dependencies:
  - TASK-122.7
  - TASK-122.9
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 127000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The operator can edit a task in Backlog while its run is in flight, and in run 72 asked that every step work against the latest task definition. The watcher compares status, assignees and title (`diffTasks`) and stores the raw task, but does not compare criteria or Definition of Done items; whether the stored raw task is enough to compare them between rounds is an open point in the design. See 'Operator changes to requirements and the task file'.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 At the start of each round factory compares the task's acceptance criteria and Definition of Done items with the run's shoulds
- [ ] #2 A changed item becomes a should that replaces the old one, a removed item's should is withdrawn, and a new item becomes a new should, each recorded as the operator's
- [ ] #3 Verify in that round judges the changed list, and the evidence page shows each change with the round it was picked up in
- [ ] #4 An edit made while a round is running takes effect at the start of the next round
- [ ] #5 The design note records how the comparison is made and whether the watcher's stored task was enough
- [ ] #6 Tests cover a changed, a removed and a new item, and an edit made mid-round
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
