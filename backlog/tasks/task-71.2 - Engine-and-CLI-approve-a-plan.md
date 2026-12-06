---
id: TASK-71.2
title: 'Engine and CLI: approve a plan'
status: To Do
assignee: []
created_date: '2026-12-05T20:45:04Z'
updated_date: '2026-12-06T05:38:27Z'
labels:
  - engine
dependencies:
  - TASK-71.1
  - TASK-72.1
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1: the operator approves the plan produced by the plan step (TASK-71.1) before factory claims the task and implements. Approval must work from the API, the factory approve command, and by moving the task to the active status by hand, which the user chose to count as approval (an exception to the rule that a manual status change on an open run aborts it). The existing approveRun handles merge approval only and must not be confused with this gate.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 RunEngine.approvePlan(runId, actor) approves a run in awaiting-plan: it records a decision of kind approve-plan with time and actor and moves the run to claimed; it refuses any other state with typed error codes (not-found, not-awaiting-plan, stopping)
- [ ] #2 POST /api/runs/:id/approve-plan calls it; factory approve on a run in awaiting-plan approves the plan and prints that the plan was approved and the run moves to implement; on an awaiting-human run it keeps its merge behaviour
- [ ] #3 A run in awaiting-plan can be aborted from POST /api/runs/:id/abort: the run becomes aborted, a decision is stored, the task gets a comment and stays in the ready status
- [ ] #4 Approval by hand: the watcher detects a task in the active status whose open run is in awaiting-plan and approves it with actor backlog, whether the move happened before or after the run reached awaiting-plan; factory own claim write cannot trigger this because claim runs only after approval
- [ ] #5 After approval claim posts the provenance comment with starting: implement and sets the active status only when the task is not already in it
- [ ] #6 Missing context paths do not refuse approval (a hand move cannot be refused); they are listed in the approval comment on the task
- [ ] #7 After claim and before implement the run syncs with base (the TASK-30 sync step), so a plan approved days later is implemented on the current base
- [ ] #8 A task moved to done by hand while its run is in awaiting-plan closes that run the way closeRunsOfDoneTasks closes awaiting-human runs
- [ ] #9 Run summaries and run detail carry the run state awaiting-plan as is, and the web RunSummary type includes it
- [ ] #10 On approval factory writes the approved plan into the task Implementation Plan field in its own marked run section through BacklogAdapter.mergePlan, so a repeat after a crash replaces that section and operator text outside it is unchanged; while the main checkout is off base the write is held and replayed as other writes are
- [ ] #11 Demonstrated end to end on a scratch repo: approve from the CLI, and separately by moving the task by hand, each leading to claim and implement
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-05: do not hand over until feature/TASK-71 has had main merged in by hand after TASK-72 is done (see TASK-72 notes).
<!-- SECTION:NOTES:END -->
