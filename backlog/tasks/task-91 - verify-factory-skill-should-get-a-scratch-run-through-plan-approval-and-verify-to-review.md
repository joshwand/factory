---
id: TASK-91
title: >-
  verify-factory skill should get a scratch run through plan approval and verify
  to review
status: To Do
assignee: []
created_date: '2026-12-10T02:46:37Z'
updated_date: '2026-12-10T02:53:24Z'
labels:
  - verify-factory
dependencies:
  - TASK-66
references:
  - .claude/skills/verify-factory/SKILL.md
ordinal: 90000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
While live-checking TASK-82.4 (run 48), an agent following the verify-factory skill could not get a scratch run to the review step as documented. Every run parks at awaiting-plan and the skill never says so or how to approve. The seeded scratch project has no CLAUDE.md, AGENTS.md, verification skill or verify.app.instructions, so the verify step blocks with "the repo gives verify no documented way to drive the real app". The agent worked around both by approving with `factory approve` and committing a CLAUDE.md to the scratch main, then using Retry. The turn cap being too low is tracked separately in TASK-66. Evidence: ~/.factory/runs/48/evidence/live-review/ (scratch-CLAUDE.md, screenshots 01-05).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 SKILL.md should say that each scratch run waits for plan approval, and show how to approve it from the CLI and from the web app
- [ ] #2 The seeded scratch project should carry the verify guidance factory needs, so a seeded agent task passes verify without manual edits
- [ ] #3 One seeded agent task should go from Up Next through plan approval, implement, verify and review to awaiting-human, with screenshots of each stage
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
