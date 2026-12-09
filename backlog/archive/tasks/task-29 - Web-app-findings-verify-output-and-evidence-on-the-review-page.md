---
id: TASK-29
title: 'Web app: findings, verify output and evidence on the review page'
status: To Do
assignee: []
created_date: '2026-11-28T06:41:25Z'
updated_date: '2026-12-09T14:38:41Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Superseded by TASK-82 (decision-3). Criteria 1 to 3 (unrequested changes first, evidence per criterion with inline screenshots, agent deviations and the review) are covered by TASK-82.3 to TASK-82.6. Criterion 4 (open question at the top with a reply box that resumes the run) is already built: QuestionList and ReplyForm on the task page, above the evidence. Archived 2026-12-09.
<!-- SECTION:NOTES:END -->
