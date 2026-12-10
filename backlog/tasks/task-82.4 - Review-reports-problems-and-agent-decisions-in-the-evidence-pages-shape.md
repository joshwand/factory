---
id: TASK-82.4
title: Review reports problems and agent decisions in the evidence page's shape
status: Up Next
assignee: []
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-09 15:23'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.3
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 80000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The reviewer today writes its own verdict and re-judges every criterion, which duplicates verify. The new page needs problems as expected, actual, comments and proposed fix with a severity, a group and the requirements they touch, plus the agent decisions it finds, and an explicit note when it disagrees with verify (_memory/knowledgeBase/designs/evidence-presentation.md, sections Problems and Decisions the agent made).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The review output schema carries problems (title sentence, severity, group, requirements or none, expected, actual, comments, proposed fix) and agent decisions (sentence, severity, requirement or not asked for, context)
- [ ] #2 The review prompt no longer asks for a per-criterion verdict, and asks for disagreements with the verify report to be stated
- [ ] #3 Tests in packages/core cover the schema and prompt
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
