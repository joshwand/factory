---
id: TASK-86
title: Send back a blocked run with a comment
status: To Do
assignee: []
created_date: '2026-12-09T20:39:32Z'
updated_date: '2026-12-21T08:27:39Z'
labels:
  - engine
  - web
dependencies:
  - TASK-20
  - TASK-136
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - packages/web/src/components/BlockedActions.tsx
ordinal: 86000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
`RunEngine.sendBack` only accepts runs that are awaiting human review or plan approval and refuses a blocked run with `not-sendable`. A blocked run offers only Abort, Retry (a fresh run that loses the work and carries no note) and Resume (more limits, no text). An operator who can see what is wrong, such as a test failure with an obvious cause, cannot point the agent at it without opening the worktree or the Claude session by hand.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 sendBack accepts a blocked run that has a comment: it records a `send_back` decision and a task comment and starts a fix round with source `human` in the existing worktree, which runs fix, sync, verify, review and evidence
- [ ] #2 A blocked send back does not use up `review.maxFixRounds`, the same as other human send backs
- [ ] #3 A blocked run whose worktree or branch is gone, or whose block happened before the worktree was prepared, is refused with its own error code, and the refusal changes nothing
- [ ] #4 POST /api/runs/:id/send-back accepts blocked runs, and the factory CLI send back command does too if one exists
- [ ] #5 The blocked-run actions in the web app include Send back with a comment box beside Abort, Retry and Resume, with the same in-flight, error and empty-comment handling as the review send back
- [ ] #6 Tests cover the engine path, the refusals, the HTTP route and the web component
- [ ] #7 factory-design.md and systemArchitecture.md describe send back from blocked
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-12-21T08:27:39Z

---

TASK-136 (resolve merge conflicts from a refused merge) builds most of what this task needs: an operator-started fix round with an optional comment from a state other than review, its HTTP route, CLI command and web comment box. Build TASK-136 first and reuse that path here; what remains for this task is accepting blocked runs, the refusal when the worktree or branch is gone (AC #3), and the button among the blocked-run actions.

---
<!-- COMMENTS:END -->
