---
id: TASK-71.4
title: Implement works from the approved plan
status: To Do
assignee: []
created_date: '2026-12-05T20:45:05Z'
labels:
  - engine
dependencies:
  - TASK-71.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 66000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1: implement starts a fresh session (the user chose not to resume the plan session), so the approved plan must give it everything it needs, starting with an exact list of files to read. The implementer no longer writes its own verification plan, so the TASK-34 guidance, verification-plan.md and the Plan file notes line need new meanings or removal.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The implement prompt carries the approved plan with the context list first, as an instruction to read those files before anything else, then the implementation and verification plans
- [ ] #2 Before the implement session starts factory checks the context paths again; a missing path is reported in the prompt and in the task notes
- [ ] #3 The implement prompt no longer asks for a verification plan or says factory records the implementer plan (EXISTING_PLAN_INSTRUCTION and the verification plan guidance are replaced); it tells the agent to ask the operator before departing materially from the approved plan (checked as prompt content)
- [ ] #4 verificationPlan is removed from the implement summary schema (and from the fix schema derived from it), and implement no longer writes the Implementation Plan field at its end
- [ ] #5 checkPlanFile and the Plan file notes line are removed; verify and review get the approved verification plan from the plan step output
- [ ] #6 Demonstrated end to end on a scratch repo: a run with an approved plan implements, verifies and reaches review
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
