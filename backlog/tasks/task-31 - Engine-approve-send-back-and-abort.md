---
id: TASK-31
title: 'Engine: approve, send back and abort'
status: To Do
assignee: []
created_date: '2026-11-28T06:41:37Z'
updated_date: '2026-12-05T20:45:26Z'
labels:
  - m3
  - engine
dependencies:
  - TASK-64
  - TASK-71.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The engine side of the human decision: merge and finish, rerun with the human's comment, or stop (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Send back records the comment as a decision and starts a fix round with it
- [ ] #2 Abort of a run with a live agent session stops the session, marks the run aborted and comments on the task (aborting a blocked run is TASK-58)
- [ ] #3 Every decision is recorded with its time so human wait time is measurable
- [ ] #4 Demonstrated end to end on a scratch repo
- [ ] #5 A reply to an agent question resumes the asking session through the same path as the TASK-33 CLI command
- [ ] #6 Send back on a run in awaiting-plan records the comment as a decision and reruns the plan step with it; the revised plan parks in awaiting-plan again, a plan revision does not count against review.maxFixRounds, and the task page can tell each plan version apart
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-03: Approve (old criteria 1 and 6: merge, task done, final summary, worktree removal, checking passed criteria) moved to TASK-64 so it does not wait for TASK-30. This task keeps send back, abort of a live session, decision timing and replies. TASK-30 still adds the sync and rerun at approve time on top of TASK-64's merge.

2026-12-03: plan revision added per decision-1 (plan step and plan approval, TASK-71 and its subtasks). Needs TASK-71.2 for the plan-approval state.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-02T07:45:50Z

---

Found while unsticking TASK-54 on 2026-12-02: a blocked run has no exit, so abort here needs to cover blocked runs as well as runs awaiting review.

- `Store.getOpenRun` (packages/core/src/store/store.ts) counts every run that is not `done` or `aborted` as open, `blocked` included.
- `decideTrigger` (packages/core/src/watcher/trigger.ts) returns "none" when the task has an open run, before it looks at `entered`. So moving a task out of ready and back in never retries it after a blocked run. The doc comment on `decideTrigger` says a task still in ready after a blocked run is "left alone", which suggests re-entering ready was meant to restart it.
- Today the only run action is reply, and it accepts only `awaiting-human` runs. Nothing in the CLI, API or web app can move a run out of `blocked`. I cleared TASK-54's run 8 by setting it to `aborted` directly in state.db.
- Run 8 blocked at claim with "project ... is not available (disabled or invalid config)". The daemon was running cd28ce9 when the TASK-15 merge changed factory.yml's `verify` to a map. A block like that is temporary, so it may be worth retrying automatically once the config loads again.
- When the engine blocks before claim it has no project context, so it posts no comment and the task shows no reason for the block.

To decide: should re-entering ready abort a blocked run and queue a new one, or should abort be the only way out?

---
<!-- COMMENTS:END -->
