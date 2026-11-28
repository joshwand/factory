---
id: TASK-23
title: Run queue and concurrency limits
status: To Do
assignee: []
created_date: '2026-11-28T06:37:54Z'
labels:
  - m4
  - engine
dependencies:
  - TASK-10
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Several tasks can trigger at once; factory needs a queue and limits on concurrent sessions. The limit values are not decided yet (design open question 1).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Queued runs start in task priority then ordinal order
- [ ] #2 Global and per-project concurrency limits from config, defaulting to 1 until the user decides
- [ ] #3 Queue position is visible in the web app
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
