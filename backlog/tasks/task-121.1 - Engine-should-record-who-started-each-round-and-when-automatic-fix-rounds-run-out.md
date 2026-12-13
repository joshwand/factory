---
id: TASK-121.1
title: >-
  Engine should record who started each round and when automatic fix rounds run
  out
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-12T06:57:03Z'
labels:
  - engine
dependencies: []
parent_task_id: TASK-121
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
`run.roundStarted` stores the fix source and text but not who started the round; for a send-back the actor is only in the separate `run.sentBack` event. When a review blocks and `review.maxFixRounds` is used up, `startAutomaticFixRound` returns without a trace and the run goes on to evidence and awaiting-human, so nothing records that the review still blocks. Run 71 (TASK-82) reached the operator this way after round 4, and the task page could not say why. The run history (TASK-121) and the status pill (TASK-119, kind `review-blocks`) need both facts as stored data. When TASK-112 lands, a review whose blocking findings all need the operator reaches the operator the same way and should be recorded the same way.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 `run.roundStarted` records the actor: `engine` for review, verify and conflict rounds, and the operator's actor (`web` or `cli`) for send-back rounds
- [ ] #2 When a review blocks and no automatic fix rounds are left, the engine appends one event (such as `run.fixRoundsExhausted`) naming the round, the review step and the limit, and starts no round
- [ ] #3 A restart between that review and evidence does not append the event twice
- [ ] #4 The run detail API exposes the event, so a client can tell a review that still blocks with no fix rounds left apart from a clean review
- [ ] #5 Tests in packages/core cover the actor for each round source, the exhausted event and the restart case
- [ ] #6 systemArchitecture.md and factory-design.md describe the actor field and the new event
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
