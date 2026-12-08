---
id: TASK-75
title: Record the cost of a session factory ends after its output
status: To Do
assignee: []
created_date: '2026-12-07T06:36:18Z'
labels:
  - engine
  - runner
dependencies: []
ordinal: 71000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the TASK-73 review (2026-12-06). When factory ends a session after its structured output (TASK-73 grace period), no result message arrives, so the step has no total_cost_usd and its cost_usd stays null. Store.getRunCostUsd sums cost_usd, so the per-run dollar budget ignores that session and later steps get a larger maxBudgetUsd than intended. Steps that hit the wall-clock or turn limit already lose their cost the same way.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A step ended by factory after its output, or by the wall-clock or turn limit, records a cost for the session when one can be obtained from a source factory may read (it must not write anything under ~/.claude)
- [ ] #2 When no cost can be obtained the step says so, and the run budget check treats that step conservatively (documented rule) instead of counting it as zero
- [ ] #3 Tests cover a grace-period end and a wall-clock end
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
