---
id: TASK-131
title: Spec Review should surface code-discovered questions before implementation
status: Done
assignee:
  - '@codex'
created_date: '2026-12-21T02:10:45Z'
updated_date: '2026-12-21T06:06:33Z'
labels: []
dependencies: []
ordinal: 140000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Standalone precursor to TASK-128. Use existing blocking Plan questions, manual approval and criteria changes. Keep Statements independent.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Trace both paths and ask once about unresolved behavior before implementation, preserving answers through revision.
- [ ] #2 Show behavior first with technical detail collapsed and legacy plans readable.
- [ ] #3 Exercise a clear task and a two-path task with an answer contrary to the recommendation.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Test prompt, saved plans, revisions, question gate and web view. Rehearse the two-path case in a scratch project. Review design and architecture, run focused tests and full suite.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### How to review

task-budget-spec · `79fe470..b9a90c4` · 15 files changed, 163 insertions(+), 74 deletions(-) · approved and merged on main in 0f3fab2

`git diff 79fe470..b9a90c4` · `open _memory/knowledgeBase/evidence/review.html` · [Open this report](../../_memory/knowledgeBase/evidence/TASK-131/evidence.md) · [Open captioned sequence](../../_memory/knowledgeBase/evidence/TASK-131/sequence.gif)

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task.

### What changed for you

The request mentions one Archive button. Plan found that Archive selected shares its code, asked once, and recorded the row-only answer before approval. Implement asked zero questions.

![Captioned sequence of captured states](../../_memory/knowledgeBase/evidence/TASK-131/sequence.gif)

![The original request describes cancellation on a single row.](../../_memory/knowledgeBase/evidence/TASK-131/task.png)

![The model identifies two paths and asks which should change.](../../_memory/knowledgeBase/evidence/TASK-131/discovery.png)

![The preview preserves immediate bulk archive and collapses the technical handoff.](../../_memory/knowledgeBase/evidence/TASK-131/specification.png)

### Significant changes

New plans require a behavior summary. The engine carries answers into revisions, the web view keeps older plans readable and Review receives the evidence directory. A fixture was corrected for type checking.

systemArchitecture.md reflects the plan contract. No repository reorganization. factory-design.md records the preview contract in 79fe470.

### Evidence per criterion

Acceptance criteria (AC) and Definition of Done (DoD)

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Trace both paths and ask once about unresolved behavior before implementation, preserving answers through revision. | 🟢 Shown | Scratch run and tests | TASK-7 run 1 preserves A. Revision carryover was tested separately. [View](../../_memory/knowledgeBase/evidence/TASK-131/run.txt) | Unreviewed |
| **AC 2** Show behavior first with technical detail collapsed and legacy plans readable. | 🟢 Shown | Screen and tests | The behavior appears above the technical details. Legacy rendering was checked in tests. [View](../../_memory/knowledgeBase/evidence/TASK-131/specification.png) | Unreviewed |
| **AC 3** Exercise a clear task and a two-path task with an answer contrary to the recommendation. | 🟡 Partly shown | Rehearsal | TASK-8 run 1 asked nothing on the earlier prompt. TASK-7 run 1 lacked a recommendation. [View](../../_memory/knowledgeBase/evidence/TASK-131/run.txt) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | systemArchitecture.md reflects the plan contract. No repository reorganization. [View](../../_memory/knowledgeBase/evidence/TASK-131/diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | factory-design.md records the preview contract in 79fe470. [View](../../_memory/knowledgeBase/evidence/TASK-131/diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](../../_memory/knowledgeBase/evidence/TASK-131/tests.txt) | Unreviewed |

Combined pnpm -r test summary

```
packages/web test:       Tests  409 passed (409)
packages/core test:       Tests  1 failed | 1412 passed | 4 skipped (1417)
packages/daemon test:       Tests  2 failed | 297 passed (299)
```

### Deviations, judgment calls and open questions

1. Ask about shared behavior before widening scope. The first rehearsal silently included bulk archive.
2. The model described a tradeoff without recommending A or B. The scripted reply chose A. The clear task used the earlier prompt. Repeat both cases on the final prompt with an explicit recommendation and an opposing reply.
3. Three failures passed on focused reruns. A clean combined run remains outstanding.

### Independent review

No independent code review yet.

### Diff summary

15 files changed, 163 insertions(+), 74 deletions(-). New plans require a behavior summary. The engine carries answers into revisions, the web view keeps older plans readable and Review receives the evidence directory. A fixture was corrected for type checking. [Files by area](../../_memory/knowledgeBase/evidence/TASK-131/diff.txt)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec Review records code-discovered questions and answers before implementation. Josh approved the reviewed scope. Merged in 0f3fab2. Build, type checking, offline replay and 155 focused tests passed on main. The original evidence records the remaining verification gaps. No clean full-suite rerun or independent code review.
<!-- SECTION:FINAL_SUMMARY:END -->
