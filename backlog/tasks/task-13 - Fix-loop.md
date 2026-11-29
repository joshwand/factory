---
id: TASK-13
title: Fix loop
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T06:10:30Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-12
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Blocking review findings and human send-backs go back to the implementer in the same session, with a cap on automatic rounds (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Blocking findings start a fix step that resumes the implement session with the findings
- [ ] #2 After a fix, verify and review run again; automatic rounds stop at review.maxFixRounds
- [ ] #3 A run whose rounds are exhausted still proceeds to evidence with remaining findings marked open
- [ ] #4 Tests use the fake runner to cover clean first review, one fix round and exhausted rounds
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
