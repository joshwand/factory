---
id: TASK-130
title: Run budgets should count resumed session costs once
status: Done
assignee:
  - '@codex'
created_date: '2026-12-21T02:08:52Z'
updated_date: '2026-12-21T06:06:33Z'
labels: []
dependencies: []
ordinal: 139000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Runs 92 and 93 include repeated cumulative SDK totals.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Count cumulative sessions once including historical runs and independent anonymous steps.
- [ ] #2 Budget enforcement and displayed costs agree across resumes, decreases and missing metrics.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Test repeated and decreasing totals, missing IDs, SDK limits and historical totals. Review architecture and design and run focused and full tests.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### How to review

task-budget-spec · `28a8417..79fe470` · 3 files changed, 49 insertions(+), 6 deletions(-) · approved and merged on main in 0f3fab2

`git diff 28a8417..79fe470` · `open _memory/knowledgeBase/evidence/review.html` · [Open this report](../../_memory/knowledgeBase/evidence/TASK-130/evidence.md) · [Open cost comparison](../../_memory/knowledgeBase/evidence/TASK-130/costs.txt)

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task.

### What changed for you

Resuming a session no longer counts earlier spend twice. TASK-122.4 run 1 drops from $49.55 to $18.00. TASK-122.7 run 1 drops from $20.10 to $10.01.

### Significant changes

Store computes increments from each session peak on read. Raw snapshots stay intact. No migration. The installed agent library applies its budget to the current call.

The Store still owns cost accounting. No architecture or repository layout change was needed. factory-design.md records resumed cost accounting and the preview contract.

### Evidence per criterion

Acceptance criteria (AC) and Definition of Done (DoD)

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Count cumulative sessions once including historical runs and independent anonymous steps. | 🟢 Shown | Read-only replay | Store totals equal the independent sum of session peaks for both runs. The Store test also covers anonymous steps. [View](../../_memory/knowledgeBase/evidence/TASK-130/costs.txt) | Unreviewed |
| **AC 2** Budget enforcement and displayed costs agree across resumes, decreases and missing metrics. | 🟡 Partly shown | Store tests | “attributes only new session spend across rounds, missing results and lower snapshots” passed. Live cutoff remains unobserved. [View](../../_memory/knowledgeBase/evidence/TASK-130/tests.txt) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | The Store still owns cost accounting. No architecture or repository layout change was needed. [View](../../_memory/knowledgeBase/evidence/TASK-130/diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | factory-design.md records resumed cost accounting and the preview contract. [View](../../_memory/knowledgeBase/evidence/TASK-130/diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](../../_memory/knowledgeBase/evidence/TASK-130/tests.txt) | Unreviewed |

Combined pnpm -r test summary

```
packages/web test:       Tests  409 passed (409)
packages/core test:       Tests  1 failed | 1412 passed | 4 skipped (1417)
packages/daemon test:       Tests  2 failed | 297 passed (299)
```

### Deviations, judgment calls and open questions

1. Keep the highest reported cost when a snapshot decreases. A genuine reset under the same session identifier could undercount spend.
2. Historical totals match the step sums. No live run crossed a budget boundary under this change. Exercise a resumed session at a controlled limit.
3. Three failures passed on focused reruns. A clean combined run remains outstanding.

### Independent review

No independent code review yet.

### Diff summary

3 files changed, 49 insertions(+), 6 deletions(-). Store computes increments from each session peak on read. Raw snapshots stay intact. No migration. The installed agent library applies its budget to the current call. [Files by area](../../_memory/knowledgeBase/evidence/TASK-130/diff.txt)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Resumed session charges now count once. Josh approved the reviewed scope. Merged in 0f3fab2. Build, type checking, offline replay and 155 focused tests passed on main. The original evidence records the remaining verification gaps. No clean full-suite rerun or independent code review.
<!-- SECTION:FINAL_SUMMARY:END -->
