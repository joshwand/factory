---
id: TASK-59
title: Retry a blocked run by resuming it in its existing worktree
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-02T08:14:35Z'
updated_date: '2026-12-07T08:43:55Z'
labels:
  - engine
  - web
dependencies:
  - TASK-58
type: feature
ordinal: 51000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-58 adds Retry, which aborts a blocked run and starts a fresh one from scratch. That throws away the partial work in the blocked run worktree, which hurts most when a long implement step hit its turn or budget limit near the end. The user asked for a resume option later (2026-12-02).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A blocked run can be resumed from the step that blocked, in its existing worktree and branch, keeping earlier steps and commits
- [ ] #2 When the block was a turn or budget limit, the user can give a higher limit for the resumed step
- [ ] #3 The web app offers Resume next to Abort and Retry on a blocked run and shows the outcome live
- [ ] #4 Demonstrated end to end on a scratch project
- [ ] #5 Resuming an agent step that blocked on a turn, wall-clock or budget limit resumes the same Claude session (its stored session id) with a note that it was stopped by the limit and should finish its work, so the agent keeps its context
- [ ] #6 The higher limit applies to the resumed step only (turns and minutes) or raises the run budget by the amount given (budget); it is recorded on the run with who gave it, and the step table shows it
- [ ] #7 Resume is also offered from the CLI (factory resume <task-id> [--turns N] [--minutes N] [--budget USD]), addressed by task and run number
- [ ] #8 A run whose worktree step crashed after creating the branch but before recording it can be resumed without failing on the existing branch
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-07 (user): when a step runs out of turns or budget, Retry should be able to add more and reuse the existing session and worktree. Seen on TASK-73 run 1 and TASK-72.2 run 1, both stopped at the 80-turn implement limit near the end of their work.
<!-- SECTION:NOTES:END -->
