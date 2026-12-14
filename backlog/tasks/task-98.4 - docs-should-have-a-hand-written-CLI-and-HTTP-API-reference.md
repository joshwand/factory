---
id: TASK-98.4
title: docs should have a hand-written CLI and HTTP API reference
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
labels: []
dependencies:
  - TASK-98.1
parent_task_id: TASK-98
ordinal: 107000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The factory CLI and the /api routes have no user documentation. Written by hand (user decision).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/cli.md documents every factory subcommand and option in packages/daemon/src/cli.ts with a usage line, what it does, and an example
- [ ] #2 docs/api.md documents every route registered in packages/daemon/src/http/ with method, path, parameters, response shape, and the auth it requires (bearer token or browser session)
- [ ] #3 docs/api.md documents the /api/events server-sent event types
- [ ] #4 Verification enumerates the commands and routes from the source and shows each appears in the pages, and runs each CLI example against a scratch FACTORY_HOME with output saved as evidence
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
