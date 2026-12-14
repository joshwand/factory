---
id: TASK-122.9
title: >-
  Factory should keep each should's task item number current after every task
  write
status: To Do
assignee: []
created_date: '2026-12-14T01:14:36Z'
labels:
  - engine
dependencies:
  - TASK-122.2
  - TASK-122.8
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 126000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A should from the task stores the item's number, and removing or splitting an item renumbers the others. Approve ticks an item only when number and text both match (`passedItemNumbers`), so a stale number loses the tick without a message. See 'Operator changes to requirements and the task file' in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After each acceptance criteria or Definition of Done write, factory reads the task again and updates the number stored on each should, matching by text
- [ ] #2 After an item is removed or split, Approve ticks the items whose shoulds passed, at their new numbers
- [ ] #3 When a should from the task has no matching item at Approve, the close-out says which should was not ticked and why
- [ ] #4 Tests cover renumbering after a removal and after a split, and a should with no matching item
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
