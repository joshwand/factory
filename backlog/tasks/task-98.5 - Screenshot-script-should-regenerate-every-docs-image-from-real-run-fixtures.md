---
id: TASK-98.5
title: Screenshot script should regenerate every docs image from real run fixtures
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
labels: []
dependencies: []
references:
  - .claude/skills/verify-factory/SKILL.md
  - packages/core/src/engine/__fixtures__/run-37/run-37.ts
parent_task_id: TASK-98
ordinal: 108000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The web app guide needs screenshots, and they must be refreshable after UI changes without a paid agent run. User decision (2026-12-11): load recorded output from real runs (like packages/core/src/engine/__fixtures__/run-37/) into a scratch factoryd store rather than run agents live. The fixtures must come from real runs, not hand-made data. The verify-factory skill (.claude/skills/verify-factory/) already launches a scratch factoryd and drives it with headless Playwright; reuse it rather than building a second launcher.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 One command launches a scratch factoryd, loads real run fixtures so the board, plan review, a waiting operator question, the evidence page, the runs view and a blocked run with Abort and Retry are all on screen, writes named PNGs to docs/images/, and cleans up
- [ ] #2 The script never touches ~/.factory or the factoryd on port 4747
- [ ] #3 Running the script twice produces images of the same pages at the same size
- [ ] #4 Any fixture data added for this task is recorded from a real run, and the task notes say which run each fixture came from
- [ ] #5 How to run the script is documented in docs/ (or the contributor notes in the README)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
