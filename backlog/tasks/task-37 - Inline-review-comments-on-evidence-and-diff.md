---
id: TASK-37
title: Inline review comments on evidence and diff
status: To Do
assignee: []
created_date: '2026-11-29T06:10:31Z'
updated_date: '2026-12-21T07:10:51Z'
labels:
  - later
  - web
dependencies:
  - TASK-20
  - TASK-82.6
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A single free-text send-back comment makes the user describe where each problem is. Commenting directly on a diff line or a walkthrough frame, collected as a draft and submitted together like a GitHub pull request review, is faster and gives the fix step exact locations. Comments should be written as operator statements (run-statements design, "Fix rounds and send-backs"). Choices and corrections on problems and agent decisions on the evidence page are TASK-135. Future work; send-back stays free text until then.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The user can comment on a diff line or a walkthrough frame; comments are kept as a draft until submitted
- [ ] #2 Submitting sends all draft comments at once as one send-back, and the fix step receives each with its location
- [ ] #3 The next run presentation shows each comment with what changed in response
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
