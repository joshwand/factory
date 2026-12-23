---
id: TASK-121
title: Task page should show a run history that says why each round started
status: Up Next
assignee: []
created_date: '2026-12-12T06:56:50Z'
updated_date: '2026-12-23T03:00:47Z'
labels:
  - web
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
ordinal: 113000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When a run goes from review or verify into a fix round, the task page does not say why. The Steps table is one flat list of steps, and the cause of each round (the review text, the operator's send-back comment, the merge conflict or the failing tests) sits in the `run.roundStarted` event, which no API route or view reads. The operator wants to see why each round started and who started it, automatic or human, without losing any data the Steps table shows.

The design was agreed with the operator through mockups built from real runs, in `_memory/knowledgeBase/requirements/run-history/`. Its README lists the decisions, `mockup.html` shows every run state, and `screenshots/in-context-TASK-115-under-run.png` shows the placement on the real task page.

Terms used by the subtasks:
- Run: one attempt at a task, from pickup to merge or abort, on one branch and worktree with one budget. Retry aborts the run and starts a new run.
- Round: one pass inside a run of build or fix, then check (sync, verify, review, evidence), on the same branch. Round 1 builds; each later round starts with a fix (or a recheck at verify). A new round starts only when the review blocks, the operator sends the run back, a sync hits merge conflicts or the verify test rerun fails.
- Step: one stage run once, with at most one agent session. Steps are numbered across the run. A plan sent back, a resume after a block and approving again after a refused merge add steps but start no round.

Related: TASK-119 (status pill; its plan was sent back on 2026-12-11 to use the shared run status model), TASK-112 (blocking findings only the operator can address, another way a blocking review reaches the operator without a fix round).

The work is split so that each subtask is one change the operator can see on the task page. They are built in this order on `feature/TASK-121`:

1. TASK-121.1: the pill says when a blocking review reached you.
2. TASK-121.2: steps are grouped into rounds, with who started each and a one-line why.
3. TASK-121.3: opening a round shows the full reason.
4. TASK-121.4: blocks, questions, approvals and waits appear between the steps.
5. TASK-121.5: the history folds into one line when the evidence should come first.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 TASK-121.1 to TASK-121.5 are Done, and on a live factoryd the task page shows the run history for a working run, a run awaiting review and a run with a send-back round
- [ ] #2 The Steps, Questions history and Decisions sections are gone from the task page, and everything they showed is in the run history
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
