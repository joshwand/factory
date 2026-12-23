---
id: TASK-144
title: >-
  Spec Review should let the operator accept, reject, correct or defer each
  assumption, proposed criterion change and gap
status: To Do
assignee: []
created_date: '2026-12-23T05:22:08Z'
labels:
  - web
  - engine
  - evidence
dependencies:
  - TASK-128
  - TASK-135
references:
  - packages/web/src/components/PlanReview.tsx
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
type: feature
ordinal: 147000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Spec Review today offers Approve plan, Abort and one free-text send-back box. Proposed acceptance criteria changes are applied all together on approval, so the operator cannot keep some and reject others, and a correction to one assumption has to be described in prose. TASK-128 makes Spec Review read run statements by id and gives each open decision an answer control; this task adds structured controls for the other items, the same way TASK-135 does for problems and decisions on the evidence page.

The user chose (2026-12-22): a rejected proposed criterion change goes back to the plan step with the next send-back so Plan does not propose it again; later is offered here as on the evidence page and creates the follow-up task when the operator submits, reusing what TASK-135 builds; no recommended option is preselected for a decision (TASK-128 criterion 4).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each assumption in Spec Review can be accepted or corrected with text; a correction is stored as an operator statement that replies to the assumption by id, and Approve still accepts every untouched assumption together
- [ ] #2 Each proposed acceptance criterion or Definition of Done change (add, amend, remove) can be accepted, rejected, edited or marked later; Approve writes only accepted and edited changes to the task, and an edited change is written with the operator text
- [ ] #3 A rejected proposed change is stored as an operator verdict on that proposal, is sent to the plan step with the next send-back, and the revised spec does not propose it again unless the operator corrected it
- [ ] #4 Each gap or contradiction can be given correction text or marked later
- [ ] #5 Marking a proposed change, gap or contradiction later creates one Backlog follow-up task when the operator submits the send-back or Approve, using the TASK-135 path, and the item shows its follow-up task id; it produces no should for this run
- [ ] #6 Any Spec Review item can take correction text, stored as an operator statement that replies to that item by id and given to the plan step on send-back
- [ ] #7 A send-back with no decision answer, no correction, no rejected or edited proposal and no general comment is refused with a message that says what is missing
- [ ] #8 The revised spec after a send-back shows each item with the operator choice or correction that applied to it, and earlier versions stay readable
- [ ] #9 The send-back and approve-plan API and the factory CLI accept the same per-item choices and corrections as the page
- [ ] #10 Tests cover accepting and correcting an assumption, each choice on a proposed change, a rejected change not proposed again, later on a gap, the refused empty send-back, and Approve writing only accepted changes
- [ ] #11 A live run in a scratch factoryd (verify-factory skill) shows a send-back with a corrected assumption, one rejected and one accepted proposed criterion, and a gap marked later; the follow-up task exists right after the send-back, the revised spec reflects each choice, and Approve writes only the accepted criterion to the task
- [ ] #12 run-statements.md records the Spec Review per-item choices as built
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
