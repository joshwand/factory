---
id: TASK-17
title: HTTP API and live events
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T07:31:09Z'
labels:
  - m3
  - api
dependencies:
  - TASK-10
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The web app needs read access to projects, runs, steps, diffs and evidence, actions for decisions, and live updates (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 factoryd serves a JSON API on 127.0.0.1 for projects, tasks, runs, steps, sessions, review findings, diff and evidence files
- [ ] #2 Server-sent events stream run and step changes
- [ ] #3 Evidence files are served only from inside FACTORY_HOME/runs (path traversal tested)
- [ ] #4 API tests run against a temporary store
- [ ] #5 Every request carries a token from factoryd.json, and Host and Origin are checked, so other local web pages cannot trigger actions
- [ ] #6 factoryd.json gains the port
- [ ] #7 Every task and question is addressed by project and task ID; task IDs repeat across projects
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-28: brought forward with TASK-18 and TASK-19 as a read-only slice for dogfooding.
<!-- SECTION:NOTES:END -->
