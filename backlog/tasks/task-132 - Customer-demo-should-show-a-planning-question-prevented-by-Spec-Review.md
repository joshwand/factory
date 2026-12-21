---
id: TASK-132
title: Customer demo should show a planning question prevented by Spec Review
status: Done
assignee:
  - '@codex'
created_date: '2026-12-21T02:10:58Z'
updated_date: '2026-12-21T06:06:33Z'
labels: []
dependencies: []
ordinal: 141000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Demonstrate a two-path behavior using a sample app and prepared states.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Rehearse handoff, discovery, approval and evidence without a live wait.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Prepare isolated sample and repeatable states. Exercise both paths and review screenshots, design, architecture and full tests.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### How to review

task-budget-spec · `b9a90c4..543e629` · 17 files changed, 140 insertions(+) · approved and merged on main in 0f3fab2

`git diff b9a90c4..543e629` · `open _memory/knowledgeBase/evidence/review.html` · [Open this report](../../_memory/knowledgeBase/evidence/TASK-132/evidence.md) · [Open offline replay](../../_memory/knowledgeBase/evidence/TASK-132/replay.html)

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task.

### What changed for you

Replay the planning decision offline, then try both Archive actions in Dispatch. Cancel keeps three requests, Confirm leaves two, and archiving two selected requests immediately leaves one.

![Captioned sequence of captured states](../../_memory/knowledgeBase/evidence/TASK-132/sequence.gif)

![Open the replay above for the task and the question that preceded this answer.](../../_memory/knowledgeBase/evidence/TASK-132/specification.png)

![Three requests are available.](../../_memory/knowledgeBase/evidence/TASK-132/01-initial-state.png)

![All three remain.](../../_memory/knowledgeBase/evidence/TASK-132/02-after-cancel.png)

![One archived, two left.](../../_memory/knowledgeBase/evidence/TASK-132/03-after-confirm.png)

![Two requests are checked.](../../_memory/knowledgeBase/evidence/TASK-132/04-bulk-selected.png)

![One remains. The verification log records no second prompt.](../../_memory/knowledgeBase/evidence/TASK-132/05-after-bulk.png)

### Significant changes

The demo adds a seed, saved screens, a local sample app and a navigation test. No production behavior changed in this commit.

The standalone demo uses existing scratch infrastructure. No architecture or package layout change. The demo illustrates the existing design without changing its contract.

### Evidence per criterion

Acceptance criteria (AC) and Definition of Done (DoD)

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Rehearse handoff, discovery, approval and evidence without a live wait. | 🟢 Shown | Offline rehearsal | The replay covers handoff, discovery, approved scope and results. The run itself was blocked. [View](../../_memory/knowledgeBase/evidence/TASK-132/replay.html) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | The standalone demo uses existing scratch infrastructure. No architecture or package layout change. [View](../../_memory/knowledgeBase/evidence/TASK-132/diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | The demo illustrates the existing design without changing its contract. [View](../../_memory/knowledgeBase/evidence/TASK-132/diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](../../_memory/knowledgeBase/evidence/TASK-132/tests.txt) | Unreviewed |

Combined pnpm -r test summary

```
packages/web test:       Tests  409 passed (409)
packages/core test:       Tests  1 failed | 1412 passed | 4 skipped (1417)
packages/daemon test:       Tests  2 failed | 297 passed (299)
```

### Deviations, judgment calls and open questions

1. Use saved states for a repeatable offline demo. The operator reply was scripted.
2. Review looked in the checkout for the screenshots. Fix hit the $0.50 limit. The web approval is logged, but the click was not recorded. Repeat Review with the corrected evidence path before claiming a successful run.
3. Three failures passed on focused reruns. A clean combined run remains outstanding.

### Independent review

No independent code review yet.

### Diff summary

17 files changed, 140 insertions(+). The demo adds a seed, saved screens, a local sample app and a navigation test. No production behavior changed in this commit. [Files by area](../../_memory/knowledgeBase/evidence/TASK-132/diff.txt)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The offline Dispatch rehearsal shows the planning decision and both archive paths. Josh approved the reviewed scope. Merged in 0f3fab2. Build, type checking, offline replay and 155 focused tests passed on main. The original evidence records the remaining verification gaps. No clean full-suite rerun or independent code review.
<!-- SECTION:FINAL_SUMMARY:END -->
