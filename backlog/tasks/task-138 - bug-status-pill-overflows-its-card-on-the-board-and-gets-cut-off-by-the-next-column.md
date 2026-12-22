---
id: TASK-138
title: >-
  bug: status pill overflows its card on the board and gets cut off by the next
  column
status: To Do
assignee: []
created_date: '2026-12-22T06:05:57Z'
labels: []
dependencies: []
references:
  - packages/web/src/styles.css
  - packages/web/src/components/StatusPill.tsx
  - packages/web/src/components/TaskCard.tsx
  - TASK-119
type: bug
ordinal: 146000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On the project board, a run status pill with a long label is wider than its card. It runs past the card's right border and the column edge, and the next column covers the rest, so the operator cannot read the end of the status, including how long the run has been waiting.

Seen on the factory board on 2026-12-21, with columns about 200 CSS px wide:

- TASK-137 (Up Next): "Plan ready for you · waiting", then cut off by the In Progress column.
- TASK-122.5 (Pending Review): "Merge refused · conflict · w", then cut off by the Done column.
- TASK-98.8 (Up Next): the teal pill of a working run also crosses the right border of its card.

Cause, from reading the code (not confirmed in a browser): `.status-pill` in `packages/web/src/styles.css` sets `white-space: nowrap` and has no width limit, so the pill cannot shrink or wrap inside a narrow card. TASK-119 added the pill. The task page shows the same component.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 At the column width where the bug was seen (about 200 CSS px), no status pill extends past the content area of its board card, for every run status kind
- [ ] #2 The full status text, including the reason and the waiting or elapsed time, is readable on the card without hovering
- [ ] #3 Status pills on the task page still display correctly
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
