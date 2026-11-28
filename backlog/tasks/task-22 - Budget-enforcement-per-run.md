---
id: TASK-22
title: Budget enforcement per run
status: To Do
assignee: []
created_date: '2026-11-28T06:37:54Z'
updated_date: '2026-11-28T06:41:38Z'
labels:
  - m4
  - metrics
dependencies:
  - TASK-7
  - TASK-26
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user wants a budget per task. Per-step limits exist in the runner; the run as a whole also needs a ceiling across all its steps (design sections 4 and 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 budgets.perRunUsd from factory.yml caps the summed cost of a run's sessions
- [ ] #2 Each step receives the remaining budget as its limit; crossing it moves the run to blocked with a task comment giving the figures
- [ ] #3 The web app shows spend against budget per run
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
