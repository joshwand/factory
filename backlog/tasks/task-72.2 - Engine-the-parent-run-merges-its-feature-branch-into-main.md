---
id: TASK-72.2
title: 'Engine: the parent run merges its feature branch into main'
status: To Do
assignee: []
created_date: '2026-12-06T05:15:01Z'
updated_date: '2026-12-06T05:17:50Z'
labels:
  - engine
  - web
dependencies:
  - TASK-72.1
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-72
ordinal: 69000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-2: the second half of feature branches. A feature branch only takes in base during its parent run, which is also the point where the operator reviews the whole feature against main and approves merging it. Conflicts between the feature and main surface here and go through the existing sync-conflict fix round.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A parent task handed to factory (trigger assignee and ready status) waits while any subtask is neither Done nor archived, under a new hold kind that is in PENDING_HOLD_KINDS, and the board shows it waits for its subtasks; once they are all Done or archived it gets a feature merge run, including after an earlier aborted or retried run
- [ ] #2 A parent with the opt-out label, or with no subtasks, runs as an ordinary task and does not wait for its subtasks
- [ ] #3 The feature merge run branches its run branch from the feature branch tip, has no implement or plan step, syncs its target (base, or the feature branch above it for a nested parent) into the run branch, then runs verify, review and evidence on the combined diff against that target, using the parent task text and criteria
- [ ] #4 A conflict in that sync, or a blocking review, starts a fix round whose fix step starts a fresh session on the implement model (there is no implement session to resume) with the conflict or review text, the parent task and the list of subtasks
- [ ] #5 Approve merges the run branch into the target the way an ordinary run merges into it, closes the parent with a final summary listing each subtask id and title, and deletes the feature branch only when its tip is an ancestor of the merge; otherwise the feature branch is kept and the task comment says which commits were not merged
- [ ] #6 A progress event for the feature branch deletion lets a restart finish the close-out without repeating it, and findMergeCommit copes with an already deleted feature branch
- [ ] #7 The parent task page shows the feature branch, its subtasks with their status, and the combined diff against the target; after the merge it shows the merged diff
- [ ] #8 Demonstrated on a scratch factoryd: the parent waits while a subtask is open, then runs, is approved, git log main shows the feature merge, and the feature branch is gone
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
