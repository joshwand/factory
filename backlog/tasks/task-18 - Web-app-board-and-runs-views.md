---
id: TASK-18
title: 'Web app: board and runs views'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T07:31:09Z'
labels:
  - m3
  - web
dependencies:
  - TASK-17
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user needs one place to see what factory is doing across projects (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 packages/web builds to static files served by factoryd
- [ ] #2 Board view lists projects with warnings (invalid config, watcher down, auto_commit on) and their factory tasks with run state
- [ ] #3 Runs view shows active and recent runs with current step, elapsed time and cost, updating live
- [ ] #4 Verified in a browser with screenshots in notes
- [ ] #5 The board shows a prominent warning naming the branch when a project's main checkout is not on its base branch (from getMainCheckoutStatus)
- [ ] #6 The board is the landing page; runs waiting on the human (ready for review, an agent question, blocked) are highlighted
- [ ] #7 Every view spans all configured projects by default, can be filtered to one, and labels each task with its project
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-28: brought forward ahead of the rest of m2 so dogfood runs can be reviewed in the app (user decision after the TASK-38 dogfood run). Read-only: answering agent questions inline moved to TASK-20.
<!-- SECTION:NOTES:END -->
