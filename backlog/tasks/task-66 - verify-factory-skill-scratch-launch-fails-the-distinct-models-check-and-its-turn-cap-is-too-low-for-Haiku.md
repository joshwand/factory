---
id: TASK-66
title: >-
  verify-factory skill: scratch launch fails the distinct-models check and its
  turn cap is too low for Haiku
status: To Do
assignee: []
created_date: '2026-12-04T02:35:57Z'
labels:
  - tooling
dependencies:
  - TASK-61
ordinal: 57000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verify-factory skill (TASK-61) writes the same model for implement and review into the scratch config.yml and factory.yml. Since TASK-12 the config check refuses that ('models.review must differ from models.implement'), so the scratch factoryd fails to load the project and falls back to port 4747, where it fails with EADDRINUSE. Its perStepTurns of 12 is also too low: in the TASK-64 demos Haiku hit the cap on 3 of 5 runs. Both TASK-64 demos worked around this in a copy of the skill by writing the Haiku model under its full ID for review and setting perStepTurns to 30. Files: .claude/skills/verify-factory/scripts/launch.sh, seed-project.sh, lib.sh.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A fresh launch.sh on main passes Doctor with no manual config edits, using distinct implement and review models chosen so the scratch runs stay cheap
- [ ] #2 The scratch per-step turn cap lets a simple file-creation task finish on the scratch implement model; demonstrated by one task reaching awaiting-human
- [ ] #3 A launch whose config fails to load stops with a clear error and never falls back to the user's port 4747
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
