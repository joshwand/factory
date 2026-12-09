---
id: TASK-82.3
title: >-
  Verify reports per-requirement method and proof excerpts, walkthrough frames
  and agent decisions
status: To Do
assignee: []
created_date: '2026-12-09T05:14:06Z'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.1
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
  - packages/core/src/engine/verify-report.ts
parent_task_id: TASK-82
ordinal: 79000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verify report today is a pass or fail per item with a file link and prose. The new page needs, per requirement, a status from the new vocabulary, the method used, and a quoted proof excerpt; a frame per walkthrough step; and the decisions the agent can see in the diff (_memory/knowledgeBase/designs/evidence-presentation.md, sections Walkthrough, Coverage, Proof rules, Decisions the agent made). This also resolves TASK-63: a diff hunk counts as proof for docs, config and code-structure requirements.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The verify report schema carries per requirement a status (pass, fail, not met, not reported, not applicable, flaky, reason wrong, or a qualified pass), a method, a proof excerpt and a note
- [ ] #2 The report carries one frame per step of each approved scenario, or Not observed with what the frame needed to show
- [ ] #3 A cited diff hunk (file and line range at the run's commit) is accepted as proof after factory checks it exists; an uncited pass that the diff does not support is still a fail
- [ ] #4 Verify blocks the run, saying what is missing, when the repo gives no documented way to drive the real app (a verification skill, or instructions in CLAUDE.md or AGENTS.md)
- [ ] #5 Tests in packages/core cover the schema, diff-hunk checking and the block
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
