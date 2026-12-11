---
id: TASK-109
title: Feature-merge runs should have a verification plan
status: To Do
assignee: []
created_date: '2026-12-11T04:47:06Z'
labels: []
dependencies: []
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A feature-merge run (a parent task whose subtasks merged onto its feature branch) has no plan step and no implement step. Its verify prompt says "No approved verification plan is stored for this run" and "There is no implementer verification plan", so the verifier picks its own method with nothing to anchor it. In run 71 (TASK-82) that let round 4 verify drop the end-to-end check round 3 had done. A feature merge is the point where the combined feature should be driven end to end, including flows that cross subtasks (for TASK-82: a run with problems and check-after-merge lines, then approve, then the follow-up tasks).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A feature-merge run gives verify a verification plan: either from a plan step the operator approves, or built from the subtasks' approved plans plus the end-to-end scenarios that cross subtasks
- [ ] #2 The plan names the user scenarios that exercise the combined feature end to end and the expected proof method for each
- [ ] #3 The verify prompt for a feature merge no longer says there is no verification plan when one exists
- [ ] #4 Tests cover plan creation or assembly for a feature-merge run
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
