---
id: TASK-29
title: 'Web app: findings, verify output and evidence on the review page'
status: To Do
assignee: []
created_date: '2026-11-28T06:41:25Z'
labels:
  - m3
  - web
dependencies:
  - TASK-19
  - TASK-14
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 29000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second half of the review page: what the reviewer agent and the verifiers found (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Review findings grouped by severity with file and line links into the diff
- [ ] #2 Verify output per verifier with pass, fail and blocked items
- [ ] #3 Evidence items with their screenshots
- [ ] #4 Verified in a browser with screenshots in notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
