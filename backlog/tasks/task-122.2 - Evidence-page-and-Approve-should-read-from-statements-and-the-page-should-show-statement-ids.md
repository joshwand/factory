---
id: TASK-122.2
title: >-
  Evidence page and Approve should read from statements, and the page should
  show statement ids
status: To Do
assignee: []
created_date: '2026-12-14T01:14:34Z'
labels:
  - engine
  - evidence
  - web
dependencies:
  - TASK-122.1
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 119000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The page and the Approve tick are built from the verify and review reports and from `evidence_results`, which stores only pass or fail and is rewritten by every evidence step. Later steps need one source, and the operator and agents need ids they can see and cite. See 'Shoulds', 'Storage' and build step 1 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 For a run that has statement rows, evidence.md is rendered from the rows and has the same sections and content as the report-based page for the run 37 fixture, apart from the ids
- [ ] #2 Each problem, decision and coverage row on the page shows its statement id
- [ ] #3 Each should has one effective status per round: verify's verdict, unless factory or review disagreed with it
- [ ] #4 Approve ticks a task item only when its should's effective status is a plain pass and the item's text is unchanged; a qualified pass is not ticked
- [ ] #5 New runs no longer write `evidence_results`; a run with no statement rows is still rendered and approved by the old path
- [ ] #6 The web app's task page shows the evidence layout (scorecard, problem blocks, walkthrough frames, coverage) for a run rendered from rows, checked in a scratch factoryd
- [ ] #7 Tests cover rendering from rows, the effective status rule and the Approve tick
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
