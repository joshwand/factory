---
id: TASK-98.8
title: >-
  update-docs skill should tell an agent which docs a change affects and how to
  update them
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:13Z'
labels: []
dependencies:
  - TASK-98.2
  - TASK-98.3
  - TASK-98.4
  - TASK-98.6
  - TASK-98.7
parent_task_id: TASK-98
ordinal: 111000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Docs drift as code changes. User decision (2026-12-11): a skill is the mechanism for now; a GitHub pre-release workflow comes later and will use this skill. The skill must be usable by factory's own implement and verify steps as well as an interactive session.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A skill at .claude/skills/update-docs/ maps source areas (CLI, HTTP routes, config schemas, engine steps, web app pages) to the docs pages they affect
- [ ] #2 The skill tells the agent how to check each mapped page against the code, how to update it, and when to re-run the screenshot script
- [ ] #3 The skill's description triggers on changes to the mapped source areas and on requests to update or check docs
- [ ] #4 Verification applies the skill to a real recent change on the branch and shows it finds the affected page
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
