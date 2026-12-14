---
id: TASK-122.6
title: Plan step should return scenarios, steps and expected methods as a list
status: To Do
assignee: []
created_date: '2026-12-14T01:14:35Z'
labels:
  - engine
  - web
dependencies:
  - TASK-122.2
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 123000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verification plan is one markdown string, and factory does not parse its Scenarios and Expected methods headings. In run 80 the plan's steps and verify's walkthrough rows did not line up (scenario 2 had 4 plan steps and 5 rows; scenario 5's four edge cases became one row), and the design's comparison of the method used with the method planned was never built. Scenario steps need ids to be shoulds. See 'Shoulds', 'Checked in the code' and build step 5 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The plan output has a list of scenarios, each with a one-line spec and its steps, and an expected method (observed, test or read) for each acceptance criterion and Definition of Done item
- [ ] #2 The plan page in the web app shows the scenarios and methods for the operator to approve, and plans stored before this change still display
- [ ] #3 When the plan is approved, factory writes a should for each scenario step
- [ ] #4 Verify gets the step shoulds with their ids and returns one verdict for each; a step with no verdict shows as not reported on the page
- [ ] #5 The walkthrough on the evidence page has one row per plan step, in plan order
- [ ] #6 Coverage shows a pass as weak when the method used is weaker than the method the plan expected for that requirement
- [ ] #7 Tests cover the plan output, the step shoulds, a missing step verdict and the method comparison; a live run in a scratch factoryd shows a walkthrough whose rows match the plan's steps
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
