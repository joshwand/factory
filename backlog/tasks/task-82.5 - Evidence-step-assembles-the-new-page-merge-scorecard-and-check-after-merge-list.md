---
id: TASK-82.5
title: >-
  Evidence step assembles the new page: merge, scorecard and check-after-merge
  list
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-09 22:00'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.2
  - TASK-82.3
  - TASK-82.4
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
  - packages/core/src/engine/evidence.ts
parent_task_id: TASK-82
ordinal: 81000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The evidence step must merge verify and review output without attributing it, de-duplicate, place each item in its most serious group, compute the scorecard, and write evidence.md in the new order (_memory/knowledgeBase/designs/evidence-presentation.md, Page order, Severity, Scorecard, Problems, Check after merge).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 evidence.md follows the page order in _memory/knowledgeBase/designs/evidence-presentation.md, leaving out empty problem groups and the Problems heading when there are none
- [ ] #2 Each scorecard cell takes the worst severity of its items, names the worst item, and adds a count when several share it
- [ ] #3 Requirements that can only be checked after merge appear as yellow unobserved problems and in the Check after merge list
- [ ] #4 Disagreements between verify and review appear in the affected item's comments
- [ ] #5 Rendering run 37's stored data, or a fixture built from it, produces a page equivalent to spikes/evidence-format/run-37-mockup.md
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
