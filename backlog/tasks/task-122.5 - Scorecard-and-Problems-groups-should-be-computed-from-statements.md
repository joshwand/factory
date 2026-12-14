---
id: TASK-122.5
title: Scorecard and Problems groups should be computed from statements
status: To Do
assignee: []
created_date: '2026-12-14T01:14:35Z'
labels:
  - engine
  - evidence
  - web
dependencies:
  - TASK-122.4
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 122000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The scorecard cell of a problem comes from the review's `group` field. Of 71 stored review problems 7 used the group 'incomplete', none red, and reviewers applied it inconsistently (run 76 filed two display bugs under the same spec items in different groups). The user chose to drop the group and compute the cells (2026-12-13). See 'Scorecard' and build step 4 in the design. This changes the Problems groups agreed in decision-3 from three to two.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each open problem shows in exactly one scorecard cell, the first that matches in this order: Compliance (about a Definition of Done should or the standing-rules should), Verification (`next` verify or later), Completeness (factory's not-met problem for a should from an acceptance criterion or the plan), Correctness (every other open problem)
- [ ] #2 A cell shows the worst severity among its problems and the title of the worst one, with the count of others at that severity
- [ ] #3 When the review disagrees with verify's pass on a should, the should is not met and factory's problem for it shows in Completeness
- [ ] #4 The review no longer reports `group`, and its prompt no longer asks for it
- [ ] #5 The Problems section has two groups: Unobserved or weakly checked (the Verification problems), and one group for the rest ordered by severity
- [ ] #6 The web app's task page shows the two groups and the scorecard for such a run, checked in a scratch factoryd
- [ ] #7 evidence-presentation.md describes the two groups and the cell rules
- [ ] #8 Reports stored with a `group` still render
- [ ] #9 Tests cover each cell rule, a problem that matches two rules, and problems addressed to the operator or about no should
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
