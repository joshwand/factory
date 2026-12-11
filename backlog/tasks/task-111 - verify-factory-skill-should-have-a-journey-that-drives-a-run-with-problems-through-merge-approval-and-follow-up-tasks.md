---
id: TASK-111
title: >-
  verify-factory skill should have a journey that drives a run with problems
  through merge approval and follow-up tasks
status: To Do
assignee: []
created_date: '2026-12-11T04:47:07Z'
labels: []
dependencies: []
references:
  - .claude/skills/verify-factory/SKILL.md
ordinal: 101000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The skill's only full agent journey (plan-to-review) seeds the plain hello.txt task, whose evidence page is all green: no problems, agent decisions or check-after-merge lines, and the journey stops before merge approval. So no verification, including round 3 of run 71 (TASK-82), has seen those page sections in a real run, or seen Approve turn check-after-merge lines into follow-up Backlog tasks (TASK-82.7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 seed-agent-task.sh has a variant whose run reliably ends with at least one problem, one agent decision and one check-after-merge line on its evidence page, within the scratch cost cap
- [ ] #2 A drive.py journey takes that run through plan approval to Ready for review, screenshots the problems, decisions and check-after-merge sections in the web app, approves the merge, and confirms the follow-up tasks exist in the scratch project's Backlog
- [ ] #3 SKILL.md and features/ document the new seed and journey, with its measured cost and duration
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
