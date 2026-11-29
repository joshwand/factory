---
id: TASK-34
title: 'Implement prompt: verification plan before coding'
status: To Do
assignee: []
created_date: '2026-11-29T02:31:53Z'
updated_date: '2026-11-29T06:10:30Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-26
  - TASK-33
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verification depends on the task, so most checks cannot be a fixed list in factory.yml. The implementer writes a verification plan before it codes, so the work is judged against a plan made before the code existed, and the task keeps the plan of record as Backlog.md expects (design section 8.1). This is prompt guidance plus one summary field, not a separate step.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The implement prompt asks for a verification plan before coding: how each acceptance criterion and DoD item will be shown, expected edge cases, nearby features to re-check, and the evidence each check should produce
- [ ] #2 The plan is returned in the implement summary and factory writes it into the task Implementation Plan field
- [ ] #3 The prompt tells the agent to ask the operator before coding when the plan involves a material product, architecture or workflow decision
- [ ] #4 Demonstrated on one live run with the plan visible in the task
- [ ] #5 The implementer saves the output of the checks it ran (tests, lint, type check) to the run's evidence folder and lists them in its summary
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
