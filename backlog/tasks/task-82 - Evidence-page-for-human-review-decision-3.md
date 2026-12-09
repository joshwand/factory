---
id: TASK-82
title: Evidence page for human review (decision-3)
status: Up Next
assignee: []
created_date: '2026-12-09T05:13:44Z'
updated_date: '2026-12-09 15:22'
labels:
  - evidence
dependencies: []
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
  - spikes/evidence-format/run-37-mockup.md
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The evidence page is slow to review: facts are scattered and repeated, items that need the operator come last, doc-only criteria fail for citing no file, and test-pass logs stand in for observing user flows. decision-3 and _memory/knowledgeBase/designs/evidence-presentation.md define a new page (scorecard, grouped problems, check after merge, agent decisions, walkthrough, coverage) and what the plan, verify, review and evidence steps must produce for it. The worked examples are spikes/evidence-format/run-{21,30,36,37}-mockup.md. The first run produced in the new format is the test of the happy-path assumption that the operator approves 90% or more of runs as-is.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A run on this repo ends with an evidence page in the order and shape _memory/knowledgeBase/designs/evidence-presentation.md describes
- [ ] #2 The first run produced in the new format is reviewed against the happy-path assumption and the result is recorded in _memory/knowledgeBase/designs/evidence-presentation.md
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
