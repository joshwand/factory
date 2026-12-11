---
id: TASK-108
title: Verify should read and use the repo verification skill, and justify any skip
status: To Do
assignee: []
created_date: '2026-12-11T04:47:06Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/prompt.ts
  - .claude/skills/verify-factory/SKILL.md
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In run 71 (TASK-82 feature merge), round 4 verify listed .claude/skills, saw verify-factory, never opened its SKILL.md, and wrote that the skill "exercises the daemon, not the page format". That was false: round 3 of the same run used the skill to produce a real new-format evidence page and screenshots of it in the web app. Round 4 instead rendered a fixture through renderEvidenceMarkdown, so the web rendering (TASK-82.6) went untested. The cause is VERIFY_GUIDANCE_INSTRUCTION in packages/core/src/engine/prompt.ts ("Factory does not prescribe how"), which lets the verifier opt out on a guess. The round 4 review accepted the substitute without comment.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When the worktree has a verification skill, the verify prompt tells the agent to read the skill file before choosing how to check, and to drive the app with it for any requirement a user can observe
- [ ] #2 A verify report that does not use an available verification skill must give a specific reason; the report schema or prompt makes that reason a required, visible part of the write-up
- [ ] #3 The review prompt tells the reviewer to check the verifier's method: replacing a live check with a fixture, unit test or function call, for a requirement a user can observe, is a finding
- [ ] #4 Tests cover the new prompt text for both the skill-present and skill-absent cases
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
