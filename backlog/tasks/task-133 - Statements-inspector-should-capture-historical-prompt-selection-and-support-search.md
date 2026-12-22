---
id: TASK-133
title: >-
  Statements inspector should capture historical prompt selection and support
  search
status: To Do
assignee: []
created_date: '2026-12-21T02:24:23Z'
labels: []
dependencies:
  - TASK-122.16
  - TASK-122
ordinal: 142000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred part of TASK-122.16, after the inspected Statements merge. Include inherited TASK-122.4 exclusion and TASK-122.7 original-input checks.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Search by ID or text, combine round, step, author, kind and effective state filters, copy ID or JSON.
- [ ] #2 Capture ordered statement sections at dispatch, truncation and ID mapping per attempt, excluding unrelated prompt text and transcripts.
- [ ] #3 Explain inclusion and omission from dispatch-time audience, time, closure and reopening with deciding links. Later updates cannot rewrite history.
- [ ] #4 Mark missing historical data unavailable. Distinguish reconstruction from capture.
- [ ] #5 Exercise two attempts with closure and reopening against real outgoing sections, missing history and run isolation. Cover inherited historical checks from all delivered integrations.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
