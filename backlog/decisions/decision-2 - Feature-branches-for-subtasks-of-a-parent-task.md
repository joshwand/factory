---
updated_date: '2026-12-06T05:18:03Z'
id: decision-2
title: Feature branches for subtasks of a parent task
date: '2026-12-06T05:14:41Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
Factory runs every task against the project baseBranch (main). Work split into subtasks needs each subtask to build on the previous ones without reaching main, and the running factoryd (built from main) must not pick up unfinished feature work. On 2026-12-05 TASK-71.1 had to be merged by hand into a task-71 branch, and its sibling subtasks could not be handed to factory because their runs would branch from main without its code.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
- A task targets its parent's feature branch, feature/<parent-id>, unless the parent has the opt-out label (factory.yml featureBranch.optOutLabel, default no-feature-branch); otherwise it targets base. A parent's own target follows the same rule, so nested features merge into the feature above.
- The worktree step resolves the target, stores it on the run and creates the feature branch from base if missing.
- Membership comes only from the Backlog parent link. The plan step does not choose a branch.
- Subtask runs branch from, sync with, diff against and merge into the feature branch; the merge moves the branch ref by compare-and-set and is refused while the branch is checked out anywhere. Task files stay on base in the main checkout.
- The feature branch takes in base only during the parent's run. A parent handed to factory waits until all subtasks are Done or archived; its run branches from the feature tip, syncs its target in, verifies and reviews the combined diff, and on Approve merges into the target, closes the parent and deletes the feature branch when its tip is in the merge. Conflicts and blocking reviews there use a fix round with a fresh session.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
- Every place that reads baseBranch for a run (worktree creation, sync, merge, diff routes, merge-time tests) resolves a per-run target branch; the main-checkout guard and backlog writes keep using base.
- Merging into a feature branch moves the branch ref after building the merge in a temporary worktree; no checkout is fast-forwarded.
- A subtask shows Done while its code exists only on the feature branch.
- Conflicts between the feature and base surface only in the parent run, where the existing sync-conflict fix round handles them.
- The parent run has no implement or plan step.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
- Branch named by a branch:<name> label on each task: considered, then dropped by the user in favour of the parent rule with a parent opt-out label.
- Feature merge started from the web app or CLI with no task: needs a run kind without a task.
- Sync base into the feature branch before every subtask run: more merge commits; rejected.
- Plan step suggests a branch: would require replacing the worktree after approval; not now.
<!-- SECTION:ALTERNATIVES:END -->

