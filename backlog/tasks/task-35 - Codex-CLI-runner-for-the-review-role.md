---
id: TASK-35
title: Codex CLI runner for the review role
status: To Do
assignee: []
created_date: '2026-11-29T06:10:31Z'
labels:
  - m2
  - runner
dependencies:
  - TASK-12
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 35000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The reviewer catches more when it comes from a different model family than the implementer. The quickest route to GPT models is the Codex CLI on the user's ChatGPT sign-in (design section 7, decision 2026-11-28). Review is read-only and one-shot, so it is the easiest role to move first; the SessionRunner interface keeps a later move to a common protocol (ACP, AHP or vsagent's JSON-RPC) open.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A Codex runner implements SessionRunner using codex exec in a read-only sandbox, with model from config
- [ ] #2 runners.review: codex in factory.yml routes the review step to it; the default stays claude
- [ ] #3 The native Codex transcript is kept as an interactive session would keep it, and the step records its session id
- [ ] #4 Turns, duration and tokens are recorded per step; cost is recorded where it can be estimated and marked as such
- [ ] #5 Demonstrated with one live review of a scratch run
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
