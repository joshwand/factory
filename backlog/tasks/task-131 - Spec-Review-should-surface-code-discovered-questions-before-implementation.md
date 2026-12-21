---
id: TASK-131
title: Spec Review should surface code-discovered questions before implementation
status: Pending Review
assignee:
  - '@codex'
created_date: '2026-12-21T02:10:45Z'
updated_date: '2026-12-21T02:47:03Z'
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
Review task-budget-spec at b9a90c4. Run git show b9a90c4. The first rehearsal expanded scope silently. After the prompt change, scratch TASK-7 run 1 asked about bulk archive before implementation and used the row-only answer. No Implement question. Clear scratch TASK-8 run 1 asked nothing. The reviewer looked in the wrong directory for proof and triggered a fix that exhausted the scratch cap. Review now gets the evidence folder, covered by a prompt test. The live question offered tradeoffs without an explicit recommendation. Revision behavior has automated coverage. See [specification](../../_memory/knowledgeBase/evidence/TASK-132/specification.png). Architecture and design updated. No layout change to the repo. Workspace run had 403 web and 297 daemon tests pass, core 1185 passed, 4 skipped, 2 failed. Both failures passed in focused reruns. Independent code review and clean full rerun outstanding.
<!-- SECTION:NOTES:END -->
