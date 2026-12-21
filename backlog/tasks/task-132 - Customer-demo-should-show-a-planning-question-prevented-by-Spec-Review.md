---
id: TASK-132
title: Customer demo should show a planning question prevented by Spec Review
status: Pending Review
assignee:
  - '@codex'
created_date: '2026-12-21T02:10:58Z'
updated_date: '2026-12-21T02:47:07Z'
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
Review task-budget-spec at 543e629. [Replay the walkthrough](../../_memory/knowledgeBase/evidence/TASK-132/replay.html) and [try Dispatch](../../_memory/knowledgeBase/evidence/TASK-132/delivered.html). Screens came from an isolated Factory run. Verify exercised cancellation, confirmation and immediate bulk archive. Offline snapshots replace restoring an active home. node demo/spec-review/replay.test.mjs checked navigation and asset paths. No production changes in this demo commit. See TASK-131 for the workspace test and review caveats.
<!-- SECTION:NOTES:END -->
