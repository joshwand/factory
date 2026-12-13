---
id: TASK-121.2
title: Run API should return each run's rounds with why and by whom each started
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-12T06:57:04Z'
labels:
  - daemon
  - engine
dependencies:
  - TASK-121.1
parent_task_id: TASK-121
ordinal: 115000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The run history (TASK-121) shows why each round started. Every label in its design is a fixed template filled from stored fields, so the web app should receive rounds as structured data and build no wording from run state itself. Today the run detail returns steps, decisions, questions and resumes, but no rounds; the cause of a round is only in `run.roundStarted` events.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 `GET /api/runs/:id` returns `rounds`, oldest first, each with: number, purpose (build for round 1, fix when it started at fix, recheck when it started at verify), source (first, review, human, conflict, verify), actor, start time, the full text the fix step received, and the step or decision that triggered it
- [ ] #2 A review round also carries the triggering review step's `summary` and model; a send-back round also carries how long the previous round waited for the operator before the send-back
- [ ] #3 Each round carries its step count, agent time and cost
- [ ] #4 Rounds stored before the actor field existed take the actor from the matching `run.sentBack` event, or `engine` for automatic sources
- [ ] #5 Tests cover each source, a run with only round 1 and an older run without the actor field
- [ ] #6 systemArchitecture.md records the response shape, and factory-design.md gets a glossary of run, round and step (as in TASK-121) for TASK-98.2's concepts guide to take over
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
