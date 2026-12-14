---
id: TASK-98.1
title: README should explain factory and get a new user to a first run
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:11Z'
labels: []
dependencies: []
parent_task_id: TASK-98
ordinal: 104000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
There is no README. A visitor to the repo needs to learn what factory is and get one task through it without reading _memory/. Other docs pages (later subtasks) link from here; leave a docs index section that those subtasks fill in.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 README.md states in its opening paragraph what factory does: watches Backlog.md projects and drives Claude Code sessions through plan, implement, review, verify and evidence in a worktree, then waits for human approval
- [ ] #2 README lists prerequisites with versions where they matter: Node, pnpm, the backlog CLI, a logged-in Claude Code, git; it does not assume asdf or any path on the author's machine
- [ ] #3 README gives install and build steps and a quick start that goes from factory start to a task assigned to @factory in the ready status, to plan approval, to approving the result
- [ ] #4 Every command in the quick start was run on a scratch FACTORY_HOME and project during verification, with the output saved as evidence
- [ ] #5 README has a Documentation section linking to the docs/ pages that exist at merge time
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
