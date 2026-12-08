---
id: TASK-71
title: Plan step and plan approval before implementation
status: To Do
assignee: []
created_date: '2026-12-05T20:44:55Z'
updated_date: '2026-12-07T06:55:53Z'
labels:
  - engine
  - web
dependencies:
  - TASK-72.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 62000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1 (2026-12-03): handing a task to factory (Up Next, assigned @factory) should not go straight to In Progress and implementation. Every run first runs a plan step, presents the plan to the operator as evidence, and waits for approval; approval (from the web app, factory approve, or moving the task to In Progress by hand) claims the task and starts implement, which works from the approved plan in a fresh session. The subtasks split the work by layer: the plan step, approval, the web view, and the implement prompt. Plan revision with comments is part of TASK-31 and TASK-20.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 All subtasks are done
- [ ] #2 Demonstrated end to end on a scratch factoryd through the web app: a task moved to Up Next and assigned to @factory is planned, waits with the plan shown on the task page, is approved, moves to In Progress, and is implemented from the approved plan through to review
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-06: TASK-73 added an instruction to the implement, fix and verify prompts telling agents not to leave background commands running (NO_BACKGROUND_INSTRUCTION). The plan prompt on feature/TASK-71 needs the same instruction before TASK-71 merges.
<!-- SECTION:NOTES:END -->
