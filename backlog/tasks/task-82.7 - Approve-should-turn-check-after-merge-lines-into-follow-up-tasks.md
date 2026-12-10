---
id: TASK-82.7
title: Approve should turn check-after-merge lines into follow-up tasks
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:07Z'
updated_date: '2026-12-10T04:12:21Z'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.5
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 83000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Some requirements can only be checked after merge (TASK-76 criterion 4, checked on the next real implement step, was lost this way). _memory/knowledgeBase/designs/evidence-presentation.md, Check after merge, says each line becomes a follow-up task on Approve.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Approving a run whose evidence has check-after-merge lines creates one Backlog task per line in the project, linked to the run's task
- [ ] #2 Approving a run with no such lines creates no task
- [ ] #3 Tests cover both cases
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
