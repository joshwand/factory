---
id: TASK-19
title: 'Web app: task page with current run review, timeline and diff'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T06:10:31Z'
labels:
  - m3
  - web
dependencies:
  - TASK-18
  - TASK-14
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The page where the user judges a run against their intent. One scrolling page ordered so a typical task can be decided in a few minutes (design sections 8.2 and 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 One scrolling page: what changed from the user's point of view first, then the sections added by TASK-29, then the file-by-file diff against base, rendered in the app
- [ ] #2 Task description and acceptance criteria, step timeline (session id, model, duration and cost per step) and decision history follow the diff
- [ ] #3 Verified in a browser with screenshots in notes
- [ ] #4 The page is per task (URL carries project and task ID): it shows the current run, lists earlier runs, and links each step to its session
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
