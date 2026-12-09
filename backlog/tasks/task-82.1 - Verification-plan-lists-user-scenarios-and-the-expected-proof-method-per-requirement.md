---
id: TASK-82.1
title: >-
  Verification plan lists user scenarios and the expected proof method per
  requirement
status: To Do
assignee: []
created_date: '2026-12-09T05:14:05Z'
labels:
  - evidence
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 77000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The walkthrough on the new evidence page needs a list of user scenarios approved before coding, and the coverage colors need to know which proof method the operator agreed to per requirement (decision-3; _memory/knowledgeBase/designs/evidence-presentation.md, sections Walkthrough and Coverage). Today plans list tests per criterion and no scenarios.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The plan step's prompt asks for a scenario list (user flows including error and empty cases, each with its steps) and an expected method (observed, test, read) for every acceptance criterion and Definition of Done item
- [ ] #2 The plan the operator approves shows the scenarios and methods, and the approved plan is stored so verify and the evidence step can read them
- [ ] #3 Tests in packages/core cover the prompt text and the stored plan fields
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
