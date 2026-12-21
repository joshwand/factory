---
id: TASK-130
title: Run budgets should count resumed session costs once
status: Pending Review
assignee:
  - '@codex'
created_date: '2026-12-21T02:08:52Z'
updated_date: '2026-12-21T02:47:00Z'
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
Review task-budget-spec, commit 79fe470. Run git show 79fe470. The Store keeps raw SDK snapshots and attributes increases over the previous session peak. Run and step totals agree. TASK-122.4 run 1 reads $18.00 and TASK-122.7 run 1 reads $10.01. The installed SDK counts the current call against maxBudgetUsd. A genuine in-session reset may understate spend. Store tests passed including decreases, anonymous steps and missing costs. Architecture and design updated on the branch. No structure change. Workspace run had 403 web and 297 daemon tests pass, core 1185 passed, 4 skipped, 2 failed. Both failed tests passed on focused reruns. No independent code review or clean full rerun yet.
<!-- SECTION:NOTES:END -->
