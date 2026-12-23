---
id: TASK-145
title: >-
  Check after merge: Once the merge is pushed, view README.md on the GitHub
  repository page and conf…
status: To Do
assignee: []
created_date: '2026-12-23T05:39:32Z'
labels: []
dependencies:
  - TASK-143
ordinal: 148000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Once the merge is pushed, view README.md on the GitHub repository page and confirm that board.png, plan-review.png and evidence-page.png load and both Mermaid diagrams render without a syntax error box.

Requirement: AC1 screenshot near the top, AC2 run-flow diagram, AC3 architecture diagram
Follow-up of TASK-143, run 123. This could not be checked before the merge.
<!-- SECTION:DESCRIPTION:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
