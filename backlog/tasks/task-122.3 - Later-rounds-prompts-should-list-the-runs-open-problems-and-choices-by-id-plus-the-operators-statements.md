---
id: TASK-122.3
title: >-
  Later rounds' prompts should list the run's open problems and choices by id,
  plus the operator's statements
status: To Do
assignee: []
created_date: '2026-12-14T01:14:34Z'
updated_date: '2026-12-14T01:43:56Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.2
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 120000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each round starts from prose. In run 72 the operator's round 3 send-back replaced the review as the fix input, so the fix agent never saw an open finding and the next review raised it to red; the round 4 reviewer wrote 'The repo has no record of an operator request' about a change the operator had asked for; and 'DoD out of scope' was written out again in all 7 rounds. See 'Threads' and build step 2 in the design. TASK-110 (pointing verify at the previous round's artifacts) is related and separate.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An operator send-back comment is stored as a statement authored by the operator
- [ ] #2 From round 2, the verify, review and fix prompts list the run's open problems and choices with their ids, and the operator's statements
- [ ] #3 The review returns a verdict by id for each open problem from an earlier round: confirmed, partly addressed or not addressed; factory stores them as verdict rows and rejects a verdict that names an id it did not give out
- [ ] #4 A confirmed problem is closed and is not listed in later prompts; not addressed on a closed problem reopens it
- [ ] #5 An open problem appears once on the evidence page in every later round, with the round it was raised in, and the review prompt tells the reviewer not to restate it
- [ ] #6 A fix round the operator starts gives the fix agent the open problems addressed to fix as well as the operator's comment
- [ ] #7 The previous round's review markdown is no longer pasted into the review prompt
- [ ] #8 Approve closes the problems and choices still open and records that the operator approved with them open
- [ ] #9 Tests cover carry-over, closing, reopening and an operator send-back with an open review problem; a live run in a scratch factoryd shows the same
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
