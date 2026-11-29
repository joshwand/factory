---
id: TASK-39
title: factoryd log records run and step transitions
status: To Do
assignee: []
created_date: '2026-11-29T07:31:09Z'
labels:
  - m2
  - daemon
dependencies:
  - TASK-10
references:
  - /Users/josh/.factory/runs/1/evidence/evidence.md
priority: high
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the first dogfood run (TASK-38) factoryd's log showed only startup; every run and step transition went to the store's events table alone, so a watcher on the log saw nothing for 30 minutes after the run had finished. The log should be enough to follow a run without querying state.db.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each run state change and each step start and end is logged with project, task ID, run ID and, for agent steps, session ID, model, turns and cost
- [ ] #2 Blocked runs and step errors are logged at warn or error level with the reason
- [ ] #3 A test covers the log lines for one run going from queued to awaiting-human
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
