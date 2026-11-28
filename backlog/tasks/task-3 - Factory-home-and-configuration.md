---
id: TASK-3
title: Factory home and configuration
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:51Z'
updated_date: '2026-11-28T07:28:20Z'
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
- [x] #1 FACTORY_HOME (default ~/.factory) is created on first use with config.yml
- [x] #2 zod schemas for the global config and per-project factory.yml as in design section 4, with defaults
- [x] #3 Loading a project resolves its backlog folder (backlog/ or .backlog/, or backlog_directory) and checks every statusMap value exists in its Backlog.md statuses
- [x] #4 Invalid project config yields a typed error naming the field; the project is marked disabled, other projects still load
- [x] #5 Unit tests cover valid config, missing status, both folder layouts and invalid YAML
- [x] #6 factory.yml schema includes worktree preparation (setup commands, files to copy from the main checkout, environment variable allowlist) and a {port} placeholder for verifier URLs and start commands
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Sonnet subagent, branch worktree-agent-a7b6dc7c0deefd9fa (6dcf8e3), merged as part of main before 4b62f07. Orchestrator changed DEFAULT_CONCURRENCY_LIMIT from 2 to 1 (open question 1 undecided) and the test to use the constant.
Verification on main after merging TASK-3/4/6: pnpm -r build passes; pnpm -r test core 42 passed, daemon 1, web 1; typecheck clean. src/config 12 tests.
Choices: global fields projects/webPort(4747)/concurrencyLimit/models/budgets; per-project models and budgets are not merged with global ones by the loader (consumer merges); no tilde expansion of project paths.
DoD: systemArchitecture.md and repoStructure.md updated; design section 4 unchanged (field names now recorded in systemArchitecture.md).
<!-- SECTION:NOTES:END -->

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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Factory home creation, zod schemas for global config.yml and per-project factory.yml (status map, trigger, models, budgets, review rounds, worktree preparation, verifiers with {port}), Backlog.md config discovery for all layouts, status-map validation, and typed errors that disable only the bad project. 12 tests.
<!-- SECTION:FINAL_SUMMARY:END -->
