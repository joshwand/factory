---
id: TASK-98.6
title: docs should have a web app guide with screenshots
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
labels: []
dependencies:
  - TASK-98.1
  - TASK-98.5
parent_task_id: TASK-98
ordinal: 109000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The web app is where the operator approves plans, answers questions and reviews evidence, and none of it is documented. Images come from the screenshot script so they can be refreshed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/web-app.md covers signing in, the board, the task page, plan review and approval, answering an operator question, the evidence page (problems, decisions, scorecard, checks after merge), the diff, approve and send back, the runs view, and Abort and Retry
- [ ] #2 Every screenshot in the page is produced by the screenshot script; none is captured by hand
- [ ] #3 Each documented action was performed in a scratch factoryd during verification, with screenshots saved as evidence
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
