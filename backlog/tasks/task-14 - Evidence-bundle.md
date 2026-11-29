---
id: TASK-14
title: Evidence bundle
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T06:10:30Z'
labels:
  - m2
  - evidence
dependencies:
  - TASK-34
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The human reviews a run from its evidence, and the task record needs a summary of it. Kept light: the driver's own write-up and artifacts plus the command results factory captured, with one structured piece, a result per acceptance criterion and DoD item (design section 8.3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The run's evidence folder under FACTORY_HOME/runs/<run-id>/evidence/ holds the driver's markdown write-up, the artifacts it cites and the command results factory captured
- [ ] #2 A pass or fail per acceptance criterion and DoD item is stored on the run, each linked to the artifacts that show it
- [ ] #3 The evidence summary is appended to task notes with links to the run's page in the factory web app, never absolute or home paths (tested)
- [ ] #4 The evidence step owns the transition to the review status once verify and review exist
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
