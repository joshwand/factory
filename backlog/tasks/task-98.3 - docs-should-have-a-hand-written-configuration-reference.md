---
id: TASK-98.3
title: docs should have a hand-written configuration reference
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:11Z'
labels: []
dependencies:
  - TASK-98.1
parent_task_id: TASK-98
ordinal: 106000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Users configure factory through FACTORY_HOME/config.yml and each project's factory.yml, and the only full description of the fields is the zod schemas in packages/core/src/config/. Written by hand (user decision), so the page can explain why to set a field, not just its type.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/configuration.md documents every field in the global config.yml schema and the project factory.yml schema, each with type, default and what it changes
- [ ] #2 The page explains FACTORY_HOME and its default, and the Backlog.md status mapping (ready, in progress, pending review, done) a project needs
- [ ] #3 The page includes one complete example of each file that passes the schemas; verification loads both examples through the real schema and saves the result as evidence
- [ ] #4 Verification lists every schema field and shows each one appears in the page
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
