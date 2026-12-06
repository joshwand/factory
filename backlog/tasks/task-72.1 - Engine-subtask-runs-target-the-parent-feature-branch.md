---
id: TASK-72.1
title: 'Engine: subtask runs target the parent feature branch'
status: To Do
assignee: []
created_date: '2026-12-06T05:15:01Z'
updated_date: '2026-12-06T05:17:49Z'
labels:
  - engine
  - web
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-72
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-2: the first half of feature branches. Every run currently reads the project baseBranch for worktree creation, sync, approve-time merge, merge-time tests and the diff routes (about a dozen files in core and daemon). A subtask run must use its parent feature branch for all of these, while the main-checkout guard, held backlog writes and task-file commits keep using base.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A task target branch is feature/<parent-id> (the parent id as Backlog writes it, e.g. feature/TASK-71) when it has a parent without the opt-out label, else base; a parent task own target follows the same rule from its own parent, so a nested feature merges into the feature above it
- [ ] #2 The worktree step resolves the target and stores it on the run (new runs column via a migration); a run that passed the worktree step with no stored target is treated as targeting base; the run API returns it as targetBranch and the task page and board card show it
- [ ] #3 factory.yml featureBranch.optOutLabel sets the opt-out label (exact, case-sensitive match), default no-feature-branch; unknown keys in featureBranch are rejected like other config blocks
- [ ] #4 The worktree step creates the feature branch from base when it does not exist and uses it as is when it does
- [ ] #5 A subtask run worktree branches from the feature branch; its sync step merges the feature branch tip, and the sync merge message and conflict fix text name the feature branch; its run diff is against the feature branch
- [ ] #6 mergeBaseIntoBranch, mergeRun, findMergeCommit, diffRun and the diff route take the run target branch instead of reading baseBranch; the only baseBranch readers left are the main-checkout guard, held backlog writes and commitPaths
- [ ] #7 Approve on a subtask run builds the merge in a temporary worktree and moves the feature branch with a compare-and-set update-ref; if the feature branch moved meanwhile it rebuilds, up to MAX_MERGE_BUILDS; merge-time tests run under the existing rule (merge base differs from the target tip); no checkout is fast-forwarded and the main checkout does not have to be clean
- [ ] #8 If the feature branch is checked out in any worktree (including the main checkout) the merge is refused with a new refusal reason naming the worktree, and the run returns to awaiting-human
- [ ] #9 Close-out sets the subtask Done and commits its task file on base in the main checkout; the final summary, the merged task comment and factory approve output name the branch the code went to
- [ ] #10 The diff of a merged subtask run still renders after its feature branch is deleted
- [ ] #11 Demonstrated on a scratch factoryd: two subtasks of one parent are approved in turn, the second run worktree contains the first one change, git log of the feature branch shows both merges, and git rev-parse main is unchanged
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
