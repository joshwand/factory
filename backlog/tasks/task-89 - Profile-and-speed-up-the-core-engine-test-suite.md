---
id: TASK-89
title: Profile and speed up the core engine test suite
status: To Do
assignee: []
created_date: '2026-12-09T21:53:29Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/engine.test.ts
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The packages/core vitest suite takes about 75s, and most of it is src/engine/engine.test.ts: running just engine, prompt and review tests took about 60s in the TASK-82.3 implement session (run 47). Implement agents rerun these tests many times while fixing failures; in that session 6 core runs between 40s and 120s took up about 10 of its 22 minutes, and one run hit the 120s Bash tool timeout and went to the background. The cause is not yet known.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A per-test timing breakdown of engine.test.ts is recorded in the task notes, naming the slowest tests and where their time goes
- [ ] #2 The full packages/core suite runs in under half its current time (about 75s now), or the notes explain why that is not achievable and what the floor is
- [ ] #3 No test is removed or weakened to save time without the change being listed in the notes and approved
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
