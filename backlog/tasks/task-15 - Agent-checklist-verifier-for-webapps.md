---
id: TASK-15
title: Agent-checklist verifier for webapps
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-28T06:41:37Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-14
  - TASK-28
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Studio and similar webapps need behavior checked in a browser, not just tests. A driver session works through a checklist against the dev server and must cite a screenshot per verdict (design section 8).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Driver session has only browser tools (chrome-devtools MCP) and returns one verdict per checklist item citing a screenshot; uncited verdicts become fail
- [ ] #2 Checklist comes from the task's acceptance criteria or a configured file
- [ ] #3 Screenshots and driver cost land in the evidence bundle
- [ ] #4 Demonstrated against a small sample webapp with one passing and one failing item
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
