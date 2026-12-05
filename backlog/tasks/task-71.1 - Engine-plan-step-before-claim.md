---
id: TASK-71.1
title: 'Engine: plan step before claim'
status: To Do
assignee: []
created_date: '2026-12-05T20:45:03Z'
labels:
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1 (2026-12-03): every run starts with a plan step so the operator approves the approach before any code is written. Today a triggered run claims the task (status In Progress) and goes straight to implement, and the implementer writes its own verification plan unseen. This task adds the plan step and the waiting state; approving the plan is a separate task. The worktree and prepare move ahead of the plan step because agents only run in run worktrees, and claim moves after approval so the task stays in the ready status while factory plans.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The plan session runs in the run worktree on models.plan (global and project config, default the implement model), counts against perRunUsd and the per-step limits, and can ask the operator a question that the reply resumes
- [ ] #2 The plan prompt gives the task, its Implementation Plan field with factory run sections labelled as previous runs, and asks the agent to judge whether the existing plan is enough and to say why
- [ ] #3 The plan step returns structured output: implementation plan, verification plan covering every acceptance criterion and DoD item, a context list of {path, why} entries for the implementer to load first, and the verdict on any existing plan with its reason; the output is stored on the step row
- [ ] #4 After the step factory checks each context path exists in the worktree and stores the missing ones with the output
- [ ] #5 A triggered run goes queued, worktree, prepare, plan, then parks in run state awaiting-plan; claim no longer runs first and the task stays in the ready status
- [ ] #6 plan is a resumable run state (rerun after a restart, with the usual step attempt limit); awaiting-plan is a parked state like awaiting-human, which the engine does not pick up on its own
- [ ] #7 When the run enters awaiting-plan factory comments on the task with the run id and that a plan waits for approval; a block before claim comments with the run id and executor so the task shows which run it was
- [ ] #8 A run waiting for a reply to a question asked during the plan step is distinguishable from one waiting for plan approval in the run summary and the reply logic
- [ ] #9 Runs that were already claimed before this build started continue without a plan step
- [ ] #10 Test: when the agent judges the existing plan sufficient, the run still parks in awaiting-plan
- [ ] #11 Context list paths must be relative to the worktree and stay inside it; an empty list is allowed only when the agent explains why
- [ ] #12 Demonstrated end to end on a scratch repo: a triggered task is planned and waits, with the task still in the ready status
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
