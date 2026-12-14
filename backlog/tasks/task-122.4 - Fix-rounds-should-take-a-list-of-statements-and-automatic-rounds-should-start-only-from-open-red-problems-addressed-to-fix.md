---
id: TASK-122.4
title: >-
  Fix rounds should take a list of statements, and automatic rounds should start
  only from open red problems addressed to fix
status: To Do
assignee: []
created_date: '2026-12-14T01:14:34Z'
labels:
  - engine
dependencies:
  - TASK-122.3
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 121000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A fix round's input is one text blob, and the review's `blocking` flag starts automatic rounds. In run 71 a criterion only the operator could close started two fix rounds that could not help (TASK-112 asks for a flag to prevent that; this task delivers it through `next`, so TASK-112 can be closed with it). See 'Who acts next', 'Fix rounds and send-backs' and build step 3 in the design. TASK-121.1 records who started each round and is separate.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The review reports who acts next on each problem (fix, verify, operator, later or nobody), and its prompt explains each value, with a criterion that only the operator can close as the example for operator
- [ ] #2 A fix round's input is stored as a list of statement ids plus the sender's comment, and the fix prompt gives each listed statement in full
- [ ] #3 An automatic fix round starts only when an open red problem has `next: fix`
- [ ] #4 When every open red problem is addressed to the operator, no automatic round starts and the run goes to awaiting-human with those problems shown first on the evidence page
- [ ] #5 When a review has red problems of both sorts, a fix round starts for the ones addressed to fix
- [ ] #6 The fix agent returns a verdict for each statement it was given: addressed, or declined with a reason; addressed does not close the problem
- [ ] #7 Rounds started by a failing test rerun or a merge conflict work as before, with their input stored as a statement from factory
- [ ] #8 The task notes and the merge message say a review blocked merging when an open red problem exists, whoever it is addressed to
- [ ] #9 Fix rounds stored before this change still display
- [ ] #10 Tests cover operator-only, fixable-only and mixed reviews, and each round source
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
