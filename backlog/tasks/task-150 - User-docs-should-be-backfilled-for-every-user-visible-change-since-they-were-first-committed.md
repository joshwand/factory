---
id: TASK-150
title: >-
  User docs should be backfilled for every user-visible change since they were
  first committed
status: To Do
assignee: []
created_date: '2026-12-23T08:25:56Z'
labels: []
dependencies: []
references:
  - TASK-98
  - TASK-120
  - .claude/skills/update-docs/SKILL.md
  - docs/screenshots.md
type: docs
ordinal: 152000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user docs (README.md and docs/) were written on feature/TASK-98 between 2026-12-14 (124862b, the README) and 2026-12-22, while many features merged to main. No Definition of Done item required doc updates, so most of that work never touched the docs: 59 non-merge commits under packages/ since 124862b changed no docs page (counted at c01f201). Many are test-only or internal, but the user-visible ones need checking.

Review the history from 124862b, not from each page's last edit. A page's last commit often fixed one detail and does not show that the rest of the page was checked.

Gaps found by searching the docs when this task was created (starting examples, not the full list):

- TASK-139: the "Assign to factory" action on board cards and the task page is not mentioned in any page.
- TASK-140: queueing a parent task now queues its subtasks; docs/workflow.md (Subtasks and feature branches) does not say so.
- TASK-126: factory now runs `verify.tests` itself and gives Verify the result, but docs/configuration.md and docs/workflow.md still say the verify agent runs the tests.

The docs images were last regenerated on 2026-12-21 (6ada72e), before later web changes such as TASK-138, TASK-139 and TASK-142.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every non-merge commit under packages/ from 124862b to the HEAD the work starts from is accounted for in the task notes, grouped by task, with the docs pages it affected or the reason it needs no docs change
- [ ] #2 Every user-visible change in that range is described correctly in README.md or the relevant docs/ page, including the TASK-126, TASK-139 and TASK-140 gaps named in the description
- [ ] #3 Statements in README.md and docs/ that those changes made wrong are corrected, and Source lines name the files and symbols that now implement the described behavior
- [ ] #4 All images in docs/images/ are regenerated with the docs screenshot script and match the current web app
- [ ] #5 The update-docs skill file map covers any source file or docs page the review finds missing from it
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 User documentation (README.md and docs/, including screenshots) is updated for every user-visible change, using the update-docs skill to find the affected pages; list the pages changed in the task notes or explain why none is needed.
<!-- DOD:END -->
