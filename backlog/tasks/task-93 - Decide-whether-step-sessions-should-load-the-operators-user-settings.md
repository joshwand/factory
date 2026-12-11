---
id: TASK-93
title: Decide whether step sessions should load the operator's user settings
status: To Do
assignee: []
created_date: '2026-12-10T02:46:38Z'
updated_date: '2026-12-10T02:53:25Z'
labels:
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
factory loads setting sources project and user for every step (SETTING_SOURCES in packages/core/src/runner/sdk-runner.ts; design decision 2026-11-28 in factory-design.md, "revisit when metrics comparisons need cleaner runs"). The live check of TASK-82.4 showed the effect: the reviewer of a scratch project said "The user's global rules were also checked" and cited NoChangelogComments and NoMagicValues from ~/.claude/CLAUDE.md, rules that project never declared. That makes reviews and verify judge projects against the operator's personal rules, and makes runs depend on what is in ~/.claude at the time.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A Backlog decision should record whether each step loads user settings, deciding review and verify separately from implement
- [ ] #2 If the decision drops user settings for a step, a real review run on a project without those rules should no longer cite rules from ~/.claude/CLAUDE.md
- [ ] #3 factory-design.md should describe the chosen behaviour
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
