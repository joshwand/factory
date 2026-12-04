---
id: TASK-30
title: Keep run branches current with base
status: To Do
assignee: []
created_date: '2026-11-28T06:41:37Z'
updated_date: '2026-12-04T02:38:58Z'
labels:
  - m2
  - git
  - engine
dependencies:
  - TASK-13
  - TASK-6
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verification and review run on the run branch as it was when the agent forked it. If base moved in the meantime, the result that will be merged is unverified, and a conflict needs the agent to see conflict markers in its worktree (design section 6, sync step).

Scope decisions (Josh, 2026-12-03):
- Sync merges the current base into the run branch in the run worktree (a merge commit, no rebase), so the agent's commits stay as they are and a conflict leaves normal conflict markers.
- No verify and review rerun at approve. TASK-64's merge step already runs setup and verify.tests on the merged result when base moved after the branch's last sync; that stays the approve-time check. Remove the approve-time rerun from the design doc's merge bullet.
- Fix rounds started by a sync conflict do not count against review.maxFixRounds.
- Built by a factory run (assigned to @factory), approved through the TASK-64 Approve button.

Background: TASK-62 gives rounds and startRound; TASK-13 gives the fix step, whose input is {text, source} (sources review and human today); TASK-64's mergeRun decides whether base moved from the branch's merge base with base.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Before each verify (after implement and after each fix) a sync step merges the current base branch into the run branch in the run worktree with a merge commit; when the sync brought in changes it reruns the project's setup commands; when base has not moved it changes nothing
- [ ] #2 The sync is a recorded step (role sync) in the run's current round and appears in the factoryd transition log and the web app's steps; a factoryd restart during or after a sync makes no second merge commit and does not repeat a finished sync
- [ ] #3 A conflict leaves the conflict markers in the worktree and starts a fix round with a new fix source conflict, whose prompt lists the conflicted files and tells the agent to resolve them and commit the merge; the round then runs sync, verify, review and evidence and the run returns to the human
- [ ] #4 Conflict fix rounds do not count against review.maxFixRounds; if the fix ends with the merge still unresolved (conflict markers or unmerged paths remain, or no merge commit), the run blocks with the conflicted files in the reason
- [ ] #5 The run diff in the web app and the evidence bundle show the run's own changes, not the base changes a sync brought in
- [ ] #6 Approve (TASK-64) runs no merge-time tests for a branch synced to the current base tip, and still runs them when base moved after the last sync
- [ ] #7 Fake-runner tests against temporary repos cover a clean sync, a no-op sync, a sync that reruns setup, a conflict resolved by the fix step, a fix that leaves the conflict unresolved, a restart during the sync, and the diff after a sync
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
