---
id: TASK-29
title: 'Web app: findings, verify output and evidence on the review page'
status: To Do
assignee: []
created_date: '2026-11-28T06:41:25Z'
updated_date: '2026-11-29T03:27:56Z'
labels:
  - m3
  - web
dependencies:
  - TASK-14
  - TASK-19
  - TASK-33
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 29000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The evidence half of the review page: what the run changed beyond the task, what proves each criterion, and what the agent and reviewer want the user to know (design sections 8.2 and 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Unrequested changes the reviewer called out are shown before the evidence
- [ ] #2 Evidence per acceptance criterion and DoD item with its pass or fail; screenshots and recordings show inline next to the criterion and open full size in a viewer
- [ ] #3 The agent's deviations and open questions, and the reviewer's markdown review, are shown
- [ ] #4 An open agent question is shown at the top with a reply box that resumes the run
- [ ] #5 Verified in a browser with screenshots in notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
