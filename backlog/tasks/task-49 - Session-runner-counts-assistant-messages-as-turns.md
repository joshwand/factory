---
id: TASK-49
title: Session runner counts assistant messages as turns
status: To Do
assignee: []
created_date: '2026-12-01T23:06:01Z'
labels:
  - m2
  - runner
dependencies: []
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while checking TASK-34 (2026-12-01). The session runner's own turn limit (packages/core/src/runner/sdk-runner.ts, the `turns += 1` on every assistant message with no parent_tool_use_id after the first result) counts each assistant message as a turn. The Agent SDK sends one assistant message per content block, so a model turn with text plus a tool call, or several tool calls, counts as two or more. On the scratch repo, runs 12 and 13 of TASK-10 were blocked with "factory turn limit reached" (exit factory_max_turns) while the SDK reported 16 turns in run 13 against perStepTurns 40; its transcript has 42 assistant lines. TASK-34's prompt asks agents for more tool calls (saving evidence), so real runs hit this more often.

Count turns the way the SDK does: group assistant messages by their message id (one API response) or count model responses, and keep factory's abort at the SDK limit plus the slack. Check the recorded step turns too.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Factory's turn count matches the SDK's num_turns for a session with multi-block turns (test with recorded SDK messages)
- [ ] #2 A live run with many tool calls is not stopped before the SDK's own limit
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
