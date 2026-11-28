---
id: TASK-4
title: 'Store: SQLite schema and migrations'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:51Z'
labels:
  - m1
  - store
dependencies:
  - TASK-1
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The engine must survive restarts and metrics must be queryable across runs, so all state goes in SQLite via node:sqlite (design sections 3, 6 and 10).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Schema for projects, task snapshots, runs, steps, sessions, reviews, review findings, decisions and events, created through numbered migrations
- [ ] #2 Typed repository functions for the operations the engine and watcher need; no SQL outside the store module
- [ ] #3 Step rows carry the metrics fields from design section 10, including factory version
- [ ] #4 Tests run against a temporary database file and cover migration from empty and reopening an existing file
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
