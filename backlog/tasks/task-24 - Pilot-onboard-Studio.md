---
id: TASK-24
title: 'Pilot: onboard Studio'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:54Z'
updated_date: '2026-11-28T06:41:24Z'
labels:
  - m4
  - pilot
dependencies:
  - TASK-15
  - TASK-20
  - TASK-22
  - TASK-23
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First real project. Studio is a webapp plus Python tests (pytest) with its own backlog using Next Up as the ready status and auto_commit true. The user is renaming the project directory first.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Studio has a committed factory.yml with status map, commands verifier (pytest) and agent-checklist verifier (web UI)
- [ ] #2 Decision recorded on auto_commit for this project
- [ ] #3 One real Studio task runs from @factory assignment through approval and merge; its metrics are in notes
- [ ] #4 Adding factory.yml to the Studio repo is approved by the user before it is committed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
