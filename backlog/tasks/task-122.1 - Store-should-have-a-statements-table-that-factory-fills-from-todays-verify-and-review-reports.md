---
id: TASK-122.1
title: >-
  Store should have a statements table that factory fills from today's verify
  and review reports
status: To Do
assignee: []
created_date: '2026-12-14T01:14:34Z'
updated_date: '2026-12-14T01:56:13Z'
labels:
  - engine
dependencies: []
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 118000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First step of the run-statements design: get the statement rows into the database without changing what agents return or what the page shows, so later steps have ids to refer to. See 'The parts of a statement', 'Kinds', 'Storage' and build step 1 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A migration adds a `statements` table whose rows have the parts named in the design (kind, title, body, about, reply to, replaces, next, status, severity, proof, data) plus id, author, step, round and time
- [ ] #2 Before verify starts, factory writes a should for each acceptance criterion and Definition of Done item of the task (with kind, number and text) and for its own checks: merges cleanly with the target branch, the test command passes, the repo documents how to drive the app, the change follows the repo's standing rules
- [ ] #3 When a verify or review step ends in the done state, factory writes one row for each criterion result, check result, walkthrough row, test rerun, drive guidance result, problem and decision in its report
- [ ] #4 A problem row's `next` comes from today's fields: verify for the group unobserved or weakly checked, later when `checkAfterMerge` is set, fix otherwise
- [ ] #5 The problems and results factory derives itself (weak or failed statuses, rejected proof, the base test comparison) are rows authored by factory
- [ ] #6 Each statement has a short id that is unique in its run and does not change
- [ ] #7 Rows name the step that produced them, and rows of a step attempt that was retried or run again are ignored; a factoryd restart does not write a step's rows twice
- [ ] #8 Walkthrough rows are stored as verdicts that name their scenario and step; they reply to no should until the plan returns scenarios as a list
- [ ] #9 Prompts, agent output, evidence.md and Approve behave as before
- [ ] #10 Tests cover the rows written for the run 37 fixture, a retried step and a restart
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
