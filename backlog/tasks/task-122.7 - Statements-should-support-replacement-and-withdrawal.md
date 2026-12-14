---
id: TASK-122.7
title: Statements should support replacement and withdrawal
status: To Do
assignee: []
created_date: '2026-12-14T01:14:35Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.3
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 124000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Nothing in a run's record is edited, so a correction needs a way to stand in for the old statement. In run 72 a finding went from yellow to red by paraphrase, split into two later, and the reviewer had to say in prose which earlier finding it meant. See 'Changing a statement' and build step 6 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A statement can name earlier statements of the same kind in `replaces`; a replaced statement is closed and the page shows the latest version with the earlier ones behind it
- [ ] #2 A reply never replaces what it answers
- [ ] #3 A problem or choice can be replaced by the role that wrote it or by the operator, and a should only by the operator; factory rejects a statement whose `replaces` is not allowed and keeps the step's other statements
- [ ] #4 The review prompt tells the reviewer to change an earlier problem's severity or wording, or to split or merge problems, by replacing
- [ ] #5 A reference in `about` to a replaced statement resolves to what replaced it
- [ ] #6 A withdrawn verdict from a statement's author, or from the operator on any statement, closes it
- [ ] #7 A replaced or withdrawn should counts from the next round; in the round of the change the page shows the old should as replaced and the new ones as not yet judged
- [ ] #8 Tests cover replace, split, merge, a refused replacement, withdrawal and the next-round rule
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
