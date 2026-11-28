---
id: TASK-19
title: 'Web app: review page with task, timeline and diff'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-28T06:41:23Z'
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
The lightweight PR page where the user judges a run: task, timeline, diff, findings, evidence (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Shows task description and acceptance criteria
- [ ] #2 Step timeline with session id, model, duration and cost per step
- [ ] #3 File-by-file diff against base
- [ ] #4 Verified in a browser with screenshots in notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
