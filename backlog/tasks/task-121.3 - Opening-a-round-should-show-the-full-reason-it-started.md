---
id: TASK-121.3
title: Opening a round should show the full reason it started
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-12T06:57:15Z'
updated_date: '2026-12-23 03:57'
labels:
  - web
  - daemon
dependencies:
  - TASK-121.2
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
  - _memory/knowledgeBase/requirements/run-history/screenshots/v6-2-working.png
parent_task_id: TASK-121
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Today** (after TASK-121.2): each round has a one-line why, which is cut short when the reason is long.

**After this:** opening a round shows a coloured panel above its steps with who started it, when, and the full reason. You can check what the fix agent was asked to do without leaving the page.

The mockup is the orange panel in the `v6-2-working.png` screenshot: "From the web app, 8h 46m after round 2 reached you", then the comment.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Opening a round the operator sent back shows the whole comment as a quote, whether it came from the web app or the CLI, and how long the previous round had waited for the operator
- [ ] #2 Opening a round started by a blocking review shows the review's summary and model, with the full review behind a toggle
- [ ] #3 Opening a round started by a merge conflict lists the conflicted files
- [ ] #4 Opening a round started by failed tests shows the failing tests
- [ ] #5 The panel says when the round started
- [ ] #6 Round 1 has no reason panel
- [ ] #7 The text in the panel matches what the fix step received, with nothing dropped
- [ ] #8 The evidence shows an opened round for each cause next to the original text it came from
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Technical: `GET /api/runs/:id` gives a send-back round the time the previous round waited for the operator
- [ ] #5 Technical: tests cover the panel for each cause and for a round stored before this change
- [ ] #6 Technical: docs/web-app.md describes the reason panel
<!-- DOD:END -->
