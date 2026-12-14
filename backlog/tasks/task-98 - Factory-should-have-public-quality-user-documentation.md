---
id: TASK-98
title: Factory should have public-quality user documentation
status: Up Next
assignee: []
created_date: '2026-12-10T05:10:00Z'
updated_date: '2026-12-11T14:26:10Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory has no README and no docs/ folder. Its only documentation is agent-facing (_memory/, the verify-factory skill), so nobody else can install or use it, and the operator has no reference for config, CLI or the review flow. Audience: someone installing factory on their own machine, so the docs cannot assume this machine (asdf, ~/Dropbox paths, port 4747 habits). Decisions (user, 2026-12-11): reference pages are written by hand, not generated; screenshots come from real run fixtures loaded into a scratch store, not live agent runs; docs are kept current by a skill, with a GitHub pre-release workflow to follow later in a separate task. Subtasks run through factory on feature/TASK-98.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 README.md and a docs/ folder exist at the repo root and every docs page is reachable from the README
- [ ] #2 Every subtask is Done and merged into feature/TASK-98
<!-- AC:END -->
