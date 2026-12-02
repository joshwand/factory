---
id: TASK-49
title: Session runner counts assistant messages as turns
status: To Do
assignee: []
created_date: '2026-12-01T23:06:01Z'
updated_date: '2026-12-02T00:01:06Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Seen in the TASK-39 live demo (2026-12-01, evidence in ../../_memory/knowledgeBase/evidence/TASK-39/live-demo.md): turns and cost recorded per step look cumulative across a resumed session. Run 1 step 4 (implement, asked) recorded 7 turns and $0.0729. After the reply, step 8 on the same session 03a21d74 recorded 11 turns and $0.1194. TASK-33's demo showed the same pattern ($0.0345, then $0.0552). The steps row and the factoryd log line agree, so the figures come from the runner, probably from the SDK result's session totals. Check whether step turns and cost should be the difference from the previous step on the same session, and whether run cost sums double-count them.
<!-- SECTION:NOTES:END -->
