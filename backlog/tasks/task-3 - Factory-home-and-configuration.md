---
id: TASK-3
title: Factory home and configuration
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:51Z'
updated_date: '2026-11-28T07:23:34Z'
labels:
  - m1
  - config
dependencies:
  - TASK-1
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory needs a global config listing managed projects and a per-project factory.yml, because status names, verification and models vary per project (design section 4).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 FACTORY_HOME (default ~/.factory) is created on first use with config.yml
- [ ] #2 zod schemas for the global config and per-project factory.yml as in design section 4, with defaults
- [ ] #3 Loading a project resolves its backlog folder (backlog/ or .backlog/, or backlog_directory) and checks every statusMap value exists in its Backlog.md statuses
- [ ] #4 Invalid project config yields a typed error naming the field; the project is marked disabled, other projects still load
- [ ] #5 Unit tests cover valid config, missing status, both folder layouts and invalid YAML
- [ ] #6 factory.yml schema includes worktree preparation (setup commands, files to copy from the main checkout, environment variable allowlist) and a {port} placeholder for verifier URLs and start commands
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T07:23:34Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 301b3d17-c2f8-4862-b67e-c7e7e545eb42
starting: user approved parallel m1 batch (TASK-3..6) 2026-11-28

---
<!-- COMMENTS:END -->
