---
id: TASK-76
title: 'Implement prompt: leave the live demo to verify, use subagents for side work'
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-07T08:42:07Z'
updated_date: '2026-12-07T08:43:55Z'
labels:
  - engine
dependencies: []
ordinal: 72000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Implement steps are reaching the per-step turn limit (TASK-73 run 1 and TASK-72.2 run 1 stopped at 80 turns; TASK-72.1 and TASK-71.1 used 79 and 78). TASK-72.2 run 1 made 81 top-level tool calls, 79 of them shell commands, no subagents, and spent its last ten minutes driving a live verify-factory demo, which the verify step repeats. Factory counts only top-level responses as turns, so work done in a subagent does not use up the step turns, though it still costs money against perRunUsd.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The implement and fix prompts tell the agent to run the project checks and save their output as evidence, and to leave live app demonstrations (for example a scratch factoryd through the verify-factory skill) to the verify step unless a criterion can only be checked that way while coding
- [ ] #2 The implement and fix prompts tell the agent to delegate broad code searches and other self-contained side work to subagents, and to keep the main session for planning, editing and committing
- [ ] #3 Prompt tests assert both instructions are present
- [ ] #4 Checked on the next real implement step: its transcript shows the subagent use and no live demo, and its turn count is recorded in the task notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
