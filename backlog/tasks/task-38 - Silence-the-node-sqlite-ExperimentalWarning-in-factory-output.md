---
id: TASK-38
title: Silence the node:sqlite ExperimentalWarning in factory output
status: Up Next
assignee:
  - '@factory'
created_date: '2026-11-29T06:39:30Z'
labels:
  - m1
  - daemon
dependencies: []
references:
  - _memory/currentState/currentTaskState.md
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every factory CLI command and factoryd start prints "ExperimentalWarning: SQLite is an experimental feature and might change at any time" to stderr, because the store uses node:sqlite (Node 25). The line is noise in every transcript and log the user reads, and it hides real warnings. Listed as a known m1 gap. This is also the first task factory runs on its own repo (dogfooding), so keep it small.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Running factory projects list, factory worktrees prune and factory start no longer prints the SQLite ExperimentalWarning
- [ ] #2 Other process warnings, including other ExperimentalWarnings, are still printed
- [ ] #3 A test covers both the suppressed warning and a warning that still prints
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
