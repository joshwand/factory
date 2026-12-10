---
id: TASK-94
title: Engine writes the plan-waiting comment before the run shows awaiting-plan
status: To Do
assignee: []
created_date: '2026-12-10T03:30:26Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/engine.ts
  - packages/daemon/src/engine-host.test.ts
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In packages/core/src/engine/engine.ts, parkForPlanApproval sets the run to awaiting-plan and only then runs `backlog` to add the "plan awaiting approval" comment to the task. Anything that reacts to awaiting-plan (the web app, the API, an operator, a test) can edit the task while that comment write still holds the Backlog task lock, and its `backlog task edit` is refused with "is being modified by another process". This made the engine-host test "approves the plan when the operator moves the task to the active status by hand" fail in TASK-88 run 50 (~/.factory/runs/50/evidence/verify-full-test-rerun.log): the test waited for awaiting-plan and ran `backlog task edit TASK-1 -s "In Progress"` at once.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A run reaches awaiting-plan only after the plan-waiting comment write to the task has finished, whether it succeeded or failed
- [ ] #2 A failed comment write is still logged and the run still parks in awaiting-plan
- [ ] #3 Moving the task to the active status while the plan was being made still approves the plan, and a task that was already active when planning began still does not
- [ ] #4 A test pins the order: when the run is first seen in awaiting-plan, the comment is already on the task
- [ ] #5 The engine-host test "approves the plan when the operator moves the task to the active status by hand" passes 20 runs in a row under parallel load
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
