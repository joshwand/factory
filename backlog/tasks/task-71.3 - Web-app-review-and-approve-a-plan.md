---
id: TASK-71.3
title: 'Web app: review and approve a plan'
status: To Do
assignee: []
created_date: '2026-12-05T20:45:05Z'
labels:
  - web
dependencies:
  - TASK-71.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1: the operator reads the plan as evidence on the task page before approving it, the same way they read evidence before approving a merge. The board must show runs waiting for plan approval apart from runs ready for merge review, so the operator can work through a batch of plans.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The task page for a run waiting for plan approval shows the implementation plan, the verification plan, the agent verdict on any existing plan with its reason, and the context list with missing paths flagged
- [ ] #2 Approve plan (with the same Confirm step ApproveActions uses) and Abort buttons call the TASK-71.2 routes and show the outcome and each error code; runs in awaiting-plan never show the merge Approve button
- [ ] #3 awaiting-plan is added to NEEDS_HUMAN_STATES; the board card and the Needs you strip label it "Plan to approve", and runs in awaiting-human keep "Ready for review"
- [ ] #4 When there is no existing plan the verdict area says so; when the task changed after the plan was made the plan page says so
- [ ] #5 A question asked during the plan step shows the reply box on the plan page and the board, as for other steps
- [ ] #6 Demonstrated in headless Playwright against a scratch factoryd (verify-factory skill), with screenshots of the plan view, approval and the run moving on to implement
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
