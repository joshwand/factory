---
id: TASK-20
title: 'Web app: approve, send back and abort actions'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:54Z'
updated_date: '2026-11-29T07:31:09Z'
labels:
  - m3
  - web
  - engine
dependencies:
  - TASK-29
  - TASK-31
  - TASK-33
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The review page needs the buttons that drive the engine's decision handling, with the outcome shown live (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Demonstrated end to end on a scratch repo through the web app
- [ ] #2 Approve, Send back (with a comment box) and Abort buttons call the API and show the outcome, including a refused or conflicting merge
- [ ] #3 An agent question can be answered inline from the board and from the task page, which resumes the run
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
