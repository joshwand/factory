---
id: TASK-40
title: Factory should write the task-record parts of the Definition of Done
status: To Do
assignee: []
created_date: '2026-11-29T07:31:10Z'
updated_date: '2026-12-10T04:12:21Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-26
references:
  - /Users/josh/.factory/runs/1/evidence/evidence.md
ordinal: 40000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Projects' Definition of Done items often ask the agent to write into the task (this repo's DoD asks for the test summary line in the task notes). Factory agents may not edit tasks, so in the TASK-38 dogfood run that item could not be met as written. Factory owns the task record, so it should do those writes from the agent's summary.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The implement and fix summaries carry the verification lines the agent reports (for example test summary lines) as their own field, and factory appends them to the task notes as a separate entry
- [ ] #2 The step prompt tells the agent that factory records task notes and criteria checks, and that it should put task-record content in its summary instead
- [ ] #3 Demonstrated on one live run whose DoD asks for a notes entry
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
