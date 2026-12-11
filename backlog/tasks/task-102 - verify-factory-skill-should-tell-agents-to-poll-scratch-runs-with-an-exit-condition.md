---
id: TASK-102
title: >-
  verify-factory skill should tell agents to poll scratch runs with an exit
  condition
status: To Do
assignee: []
created_date: '2026-12-10T14:45:48Z'
labels:
  - verify-factory
dependencies: []
references:
  - .claude/skills/verify-factory/SKILL.md
ordinal: 95000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In run 52 (TASK-82.5 verify, session c8dc9f7d-b102-459e-bf6d-85f0aa881dac) the verify agent replied to a scratch run's question, then ran one shell command that polled /api/runs/1 forty times at 15-second intervals with no early exit. The planner finished about 15 seconds later and the scratch run moved to awaiting-plan, which needs the agent itself to approve. The agent could not act until the loop ended, so it lost about 10 minutes and looked stalled from outside. The same session also called 'factory reply' with the wrong arguments once and got the usage message. TASK-91 covers documenting plan approval; this task covers how the skill tells agents to wait.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 SKILL.md should tell agents to poll a scratch run in a loop that exits as soon as the run state or current step changes, and immediately on states that need the agent to act (awaiting-plan, awaiting-human, an open question) or on terminal states
- [ ] #2 SKILL.md should cap a single poll command at about 5 minutes and have it print the state it exited on
- [ ] #3 The skill should provide a wait helper (for example a drive.py subcommand) that does this polling, so agents do not hand-write sleep loops
- [ ] #4 SKILL.md should show the exact argument form of factory reply and factory approve
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
