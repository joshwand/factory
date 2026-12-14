---
id: TASK-98.2
title: docs should have a workflow and concepts guide
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:11Z'
labels: []
dependencies:
  - TASK-98.1
documentation:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-98
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A user handing a task to factory needs to know what happens to it, what they must do at each wait, and what factory will and will not touch. The design doc (_memory/knowledgeBase/designs/factory-design.md section 6 and 8) has this for agents and designers; this page is for users.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/workflow.md follows one run from trigger to merge: trigger (assignee and ready status), plan and plan approval (including approval by moving the task to In Progress), claim, worktree, implement, verify, review, fix rounds, evidence, approve and merge, send back with comments
- [ ] #2 The page explains operator questions: how an agent asks, where the question appears, and how to reply from the web app and the CLI
- [ ] #3 The page explains subtask feature branches, the parent's feature merge run, and the opt-out label
- [ ] #4 The page explains concurrency limits, budgets, and what factory will not do: switch the main checkout, write under ~/.claude, let agents edit task files, change a project's config without approval
- [ ] #5 Every behaviour the page describes matches the code on the branch; the verify step cites the source for each section
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
