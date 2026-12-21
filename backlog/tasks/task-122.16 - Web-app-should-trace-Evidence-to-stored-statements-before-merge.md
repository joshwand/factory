---
id: TASK-122.16
title: Web app should trace Evidence to stored statements before merge
status: Done
assignee:
  - '@codex'
created_date: '2026-12-19T07:18:54Z'
updated_date: '2026-12-21T06:06:34Z'
labels:
  - web
  - evidence
dependencies:
  - TASK-122.3
references:
  - packages/core/src/engine/threads.ts
  - packages/core/src/engine/evidence-from-rows.ts
  - packages/core/src/engine/statements.ts
  - packages/web/src/components/TaskPage.tsx
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 120250
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Read-only inspector for the selected run. Show what was stored and why Evidence currently shows that state. Historical prompt capture and filters move to the separate post-merge follow-up.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Browse all stored statements for the selected run, including closed records. Show stable IDs, titles, kinds, authors, steps, rounds and creation order. A run with no statements has an explicit empty state.
- [ ] #2 Inspect all stored fields, including body, author and model, time, relationships, severity, routing, verdict status, proof and kind-specific data. Separate raw values from derived state. Navigate replies and references in both directions.
- [ ] #3 Open a source statement from an Evidence item and locate the item from its statement. Trace effective verdicts to their source IDs using the same rules as Evidence.
- [ ] #4 The task page has a visible Statements link that opens the inspector in one click for the run currently shown, including when an earlier run is selected. It works before Evidence is available and requires no detour through the Runs page. Verify the link with a task that has multiple runs.
- [ ] #5 Direct links open the correct run and statement.
- [ ] #6 Trace closure and reopening in a scratch run, compare against storage and test run isolation.
- [ ] #7 Connect stored state from delivered integrations including replacements, splits, merges and withdrawals. Defer all historical prompt checks.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Reuse core status and replacement rules. Test selected-run links and empty runs, verify a populated isolated scratch instance, and check architecture, design and suites.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### How to review

task-122-inspector · `f1a5bab..29bd267` · 17 files changed, 231 insertions(+), 11 deletions(-) · approved and merged on main in 99705ed

`git diff f1a5bab..29bd267` · `open _memory/knowledgeBase/evidence/review.html` · [Open this report](../../_memory/knowledgeBase/evidence/TASK-122.16/evidence.md) · [Open interactive inspector](../../_memory/knowledgeBase/evidence/TASK-122.16/inspect.html)

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task.

### What changed for you

Follow s1 from the original issue to its closure at s2 and reopening at s3. The inspector shows stored fields alongside the current interpretation. This example uses synthetic records.

![Captioned sequence of captured states](../../_memory/knowledgeBase/evidence/TASK-122.16/sequence.gif)

![The selected run contains three stored statements.](../../_memory/knowledgeBase/evidence/TASK-122.16/inspector.png)

![The issue reports an unwanted bulk confirmation.](../../_memory/knowledgeBase/evidence/TASK-122.16/s1.png)

![The second round confirms the fix and refers to s1.](../../_memory/knowledgeBase/evidence/TASK-122.16/s2.png)

![The third round reports the regression against s1.](../../_memory/knowledgeBase/evidence/TASK-122.16/s3.png)

### Significant changes

Core derives state from eligible attempts. The daemon returns all stored attempts for the selected run. The task page links to a run-specific inspector. Filters and historical prompts are deferred to TASK-133.

systemArchitecture.md and repoStructure.md describe the inspector. run-statements.md records the inspector rules within the existing factory-design.md model.

### Evidence per criterion

Acceptance criteria (AC) and Definition of Done (DoD)

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Browse all stored statements for the selected run, including closed records. Show stable IDs, titles, kinds, authors, steps, rounds and creation order. A run with no statements has an explicit empty state. | 🟡 Partly shown | Screen and query | Three records in creation order. Empty run confirmed in storage, no empty-screen capture. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/storage.txt) | Unreviewed |
| **AC 2** Inspect all stored fields, including body, author and model, time, relationships, severity, routing, verdict status, proof and kind-specific data. Separate raw values from derived state. Navigate replies and references in both directions. | 🟡 Partly shown | Inspection | Stored details and related statements are visible. Other record kinds remain unexercised. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/inspect.html) | Unreviewed |
| **AC 3** Open a source statement from an Evidence item and locate the item from its statement. Trace effective verdicts to their source IDs using the same rules as Evidence. | 🟡 Partly shown | Thread test | Source identifiers are present. A complete Evidence round trip was not captured. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/s2.png) | Unreviewed |
| **AC 4** The task page has a visible Statements link that opens the inspector in one click for the run currently shown, including when an earlier run is selected. It works before Evidence is available and requires no detour through the Runs page. Verify the link with a task that has multiple runs. | 🟡 Partly shown | Component test | Run selection is tested. The one-click path before Evidence lacks a recording. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/tests.txt) | Unreviewed |
| **AC 5** Direct links open the correct run and statement. | 🟢 Shown | Component test | “pins a statement to its run and drops the selection when switching runs” passed. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/tests.txt) | Unreviewed |
| **AC 6** Trace closure and reopening in a scratch run, compare against storage and test run isolation. | 🟢 Shown | Scratch and tests | Both verdicts refer to s1. The thread test checks closure, reopening and isolation from other attempts and runs. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/storage.txt) | Unreviewed |
| **AC 7** Connect stored state from delivered integrations including replacements, splits, merges and withdrawals. Defer all historical prompt checks. | 🟡 Partly shown | Inspection | The example follows replies only. Replacement, split, merge and withdrawal need separate examples. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/s3.png) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | systemArchitecture.md and repoStructure.md describe the inspector. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | run-statements.md records the inspector rules within the existing factory-design.md model. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](../../_memory/knowledgeBase/evidence/TASK-122.16/tests.txt) | Unreviewed |

Combined pnpm -r test summary

```
packages/web test:       Tests  409 passed (409)
packages/core test:       Tests  1 failed | 1412 passed | 4 skipped (1417)
packages/daemon test:       Tests  2 failed | 297 passed (299)
```

### Deviations, judgment calls and open questions

1. Keep failed attempts visible while excluding ineligible records from derived state.
2. The fixture shows closure and reopening. It does not demonstrate every relationship, reverse navigation or all task-page entry paths. The synthetic run has no Git diff. Capture the missing paths on a populated multi-run task before approving Statements.
3. Three failures passed on focused reruns. A clean combined run remains outstanding.

### Independent review

No independent code review yet.

### Diff summary

17 files changed, 231 insertions(+), 11 deletions(-). Core derives state from eligible attempts. The daemon returns all stored attempts for the selected run. The task page links to a run-specific inspector. Filters and historical prompts are deferred to TASK-133. [Files by area](../../_memory/knowledgeBase/evidence/TASK-122.16/diff.txt)

### Response to review

Replaced the guided inspector example with a full task-page capture and offline snapshot. Guidance stays outside the application frame.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The task page now links to stored statements for the selected run. Josh approved the reviewed scope. Merged in 99705ed. Build, type checking, offline replay and 155 focused tests passed on main. The original evidence records the remaining verification gaps. No clean full-suite rerun or independent code review.
<!-- SECTION:FINAL_SUMMARY:END -->
