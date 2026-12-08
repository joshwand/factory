---
id: TASK-72
title: Feature branches for subtasks of a parent task
status: To Do
assignee: []
created_date: '2026-12-06T05:14:48Z'
updated_date: '2026-12-06T05:38:27Z'
labels:
  - engine
  - web
  - no-feature-branch
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 67000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-2 (2026-12-05): subtasks of a parent build on each other on feature/<parent-id> and reach main only through the parent run, so the running factoryd never picks up unfinished feature work. Today every run branches from and merges into baseBranch; TASK-71.1 had to be merged by hand into a feature branch and TASK-71.2 to TASK-71.4 cannot be handed to factory until this exists. This parent carries the no-feature-branch label so its own subtasks run against main while the feature is being built.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 All subtasks are done
- [ ] #2 After TASK-72.1 is merged and factoryd is restarted on that build, TASK-71.2 runs on feature/TASK-71 with TASK-71.1 code present
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Rollout order (2026-12-05):
1. Hand TASK-72.1 to factory. TASK-72 carries no-feature-branch, so its subtasks run on main.
2. After TASK-72.1 merges, restart factoryd on the new build (factory restart) before handing over any TASK-71 subtask. A run queued by the old build for a subtask would run on main.
3. Keep TASK-71 itself out of Up Next until TASK-72.2 is merged and factoryd restarted again; before that the daemon has no wait-for-subtasks rule and would run it as an ordinary task.
4. Keep the main checkout on main throughout. Do not check out feature/TASK-71 there: factory pauses runs and holds backlog writes while the main checkout is off base, and TASK-72.1 refuses merges into a checked-out feature branch.

2026-12-05 (user): once TASK-72 is done, and before TASK-71.2 is handed to factory, merge main into feature/TASK-71 once by hand in a temporary worktree so the TASK-71 subtasks start from current main.
<!-- SECTION:NOTES:END -->
