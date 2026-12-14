---
id: TASK-122.8
title: >-
  Factory should edit a task's own Definition of Done items as it edits
  acceptance criteria
status: To Do
assignee: []
created_date: '2026-12-14T01:14:36Z'
labels:
  - engine
  - backlog
dependencies: []
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 125000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Backlog adapter's `editCriteria` adds, amends and removes acceptance criteria only, so an operator's change to a Definition of Done should could not be written to the task. The `backlog` CLI has `--dod` and `--remove-dod`. Project-level `definition_of_done` defaults are out of scope (user, 2026-12-13): Backlog copies them into a task when it creates the task, so they are edited there like any other item. See 'Operator changes to requirements and the task file' in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The Backlog adapter can add, amend and remove Definition of Done items on a task, checking each item's number and current text before it changes it, as the criteria edit does
- [ ] #2 The write is held when the main checkout is off the base branch, as other task writes are
- [ ] #3 Factory never reads or changes `definition_of_done` in the project's Backlog config for this
- [ ] #4 Editing or removing an item that came from the project defaults changes only that task, shown by a test against the real `backlog` CLI
- [ ] #5 Tests cover add, amend, remove, a number and text mismatch, and a held write
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
