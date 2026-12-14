---
id: TASK-98.7
title: docs should have a troubleshooting page
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
labels: []
dependencies:
  - TASK-98.1
parent_task_id: TASK-98
ordinal: 110000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When factory misbehaves the user has to know where to look. The common cases today: factoryd not running or stale, a project not being watched, a main checkout off main pausing runs and holding backlog writes, a blocked run, a run that failed on a Claude Code login.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/troubleshooting.md says where factoryd's logs, factoryd.json, the store and run evidence live under FACTORY_HOME
- [ ] #2 The page gives symptom, cause and fix for each case in the description, each checked against the code that produces the symptom
- [ ] #3 The page explains factory stop, restart and start --detach and when to use each
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
