---
id: TASK-121.2
title: >-
  Task page should group steps into rounds and say who started each round and
  why
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-12T06:57:04Z'
updated_date: '2026-12-23 03:57'
labels:
  - web
  - engine
  - daemon
dependencies:
  - TASK-121.1
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
  - _memory/knowledgeBase/requirements/run-history/screenshots/v6-2-working.png
parent_task_id: TASK-121
ordinal: 115000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Today:** the Steps table is one flat list. A fix round looks like a few more rows, and the page does not say what caused it.

**After this:** a Run history section directly under the Run section replaces the Steps table. It lists rounds newest first. Each round has a heading such as "Round 3: fix", a label such as "You, sent back #1" or "Automatic, review blocked", a one-line why, its start time, agent time and cost. Its steps are listed under it, oldest first.

The mockup is the `v6-2-working.png` screenshot. Not in this task:

- The coloured panel with the full reason (TASK-121.3).
- Rows between the steps, such as blocks and approvals. The Questions and Decisions sections stay for now (TASK-121.4).
- Folding the whole history into one line. It stays open for every status for now (TASK-121.5).

The cause of a round is stored today, but the run API does not return it, and the stored record does not say who started the round.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A Run history section sits directly under the Run section, and the Steps table is gone
- [ ] #2 Rounds are listed newest first and the steps inside a round oldest first; the current round starts open, and any round can be opened or closed
- [ ] #3 Round titles say what the round is for: "Round 1: build", "Round N: fix", or "Round N: recheck" when it started at verify
- [ ] #4 When a blocking review starts a round, it says "Automatic, review blocked" with a one-line summary of the review
- [ ] #5 When the operator sends the run back, the new round says "You, sent back #N" with the start of the comment
- [ ] #6 When a merge conflict starts a round, it names the conflict and says "Automatic" if factory found it during a sync, or "You" if the operator chose to resolve it
- [ ] #7 When the verify test rerun fails, the new round says "Automatic, tests failed" with a one-line reason
- [ ] #8 Each round shows its start time, agent time, cost and number of steps
- [ ] #9 Everything the Steps table showed is still there: step number, role, state, model, start time, duration, turns, cost, error or unsuccessful exit, sign-in warning, who resumed it with what limits, and the session as a transcript link with its id on hover
- [ ] #10 A running step shows a spinner and live elapsed time, and a review step says whether it blocked or passed
- [ ] #11 A run from before this change shows its rounds and who started them
- [ ] #12 The evidence shows the same run before and after the change, a working run, and one round for each cause
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Technical: the engine records who started each round: `engine`, or the operator's `web` or `cli`, including rounds started by the resolve-merge-conflicts action
- [ ] #5 Technical: `GET /api/runs/:id` returns `rounds`, oldest first, each with number, purpose, source, actor, start time, full reason text, the step or decision that triggered it, step count, agent time and cost; a review round also has the review's summary and model
- [ ] #6 Technical: rounds stored without an actor take it from the matching `run.sentBack` event, or `engine` for automatic sources
- [ ] #7 Technical: labels come from one constant table keyed by the API's fields; no component builds wording from run state
- [ ] #8 Technical: tests cover each cause, a run with only round 1 and a run stored before the actor existed
- [ ] #9 Technical: docs/ defines run, round and step as TASK-121 does, docs/web-app.md describes the Run history section, and systemArchitecture.md records the API response
<!-- DOD:END -->
