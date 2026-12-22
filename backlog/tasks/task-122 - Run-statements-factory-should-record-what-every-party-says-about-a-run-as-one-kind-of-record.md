---
id: TASK-122
title: >-
  Run statements: factory should record what every party says about a run as one
  kind of record
status: To Do
assignee: []
created_date: '2026-12-14T01:14:33Z'
updated_date: '2026-12-21T07:11:02Z'
labels:
  - engine
  - evidence
dependencies: []
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
ordinal: 117000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each step of a run returns its own report format plus prose that repeats it, and the formats cannot refer to each other. In past runs this dropped an open review finding when the operator sent a run back, hid the operator's words from reviewers, and repeated open items every round (run 72); it also left findings in review prose that never reached the evidence page (run 80). The run-statements design replaces the formats with statements. The design, the mapping from today's fields, and the build order are in _memory/knowledgeBase/designs/run-statements.md. Subtasks follow that build order; each leaves factory working and is verified with a live run. The operator's later page controls for single items build on this and are not part of it: choices and corrections on problems and decisions (TASK-135), and comments on diff lines and frames (TASK-37).

TASK-128 extends the same run Statements into Spec Review. Keep planning decisions, operator verdicts and approved requirements traceable by ID through Evidence. TASK-128 owns the pre-approval behavior and its end-to-end check. TASK-122.6 still owns structured scenarios and expected methods.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every subtask is Done
- [ ] #2 factory-design.md section 8.3 and evidence-presentation.md describe the statement model as built, and run-statements.md is marked as built with any deviation recorded
- [ ] #3 A run with a review-started fix round and an operator send-back, driven in a scratch factoryd, shows each open problem once with its id across rounds and no verify write-up or review prose on the evidence page
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
