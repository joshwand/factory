---
id: TASK-21
title: 'Metrics: aggregation, export and view'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:54Z'
labels:
  - m4
  - metrics
dependencies:
  - TASK-17
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 21000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory improvements will be judged on time and cost, so per-step numbers must roll up per run, project and factory version (design section 10).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Run-level totals: cost, wall-clock, automatic fix rounds, send-backs, human wait time, outcome
- [ ] #2 factory metrics export writes JSONL of steps and runs
- [ ] #3 Metrics view in the web app groups by project and factory version
- [ ] #4 Tests cover aggregation over fixture runs
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
