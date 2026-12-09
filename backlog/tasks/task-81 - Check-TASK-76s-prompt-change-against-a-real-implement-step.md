---
id: TASK-81
title: Check TASK-76's prompt change against a real implement step
status: To Do
assignee: []
created_date: '2026-12-09T05:11:11Z'
labels: []
dependencies: []
references:
  - spikes/evidence-format/run-30-mockup.md
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-76 acceptance criterion 4 ('Checked on the next real implement step: its transcript shows the subagent use and no live demo, and its turn count is recorded in the task notes') was left unchecked when the task was merged and marked Done. Run 30's own implement step does not count: its factoryd reported version de8dca1-dirty, and prompt.ts at de8dca1 has neither new instruction, so that step received the old prompt. Implement steps in runs after the merge (9801f31) did receive it. Found by the evidence-format cross-check of run 30 (spikes/evidence-format/run-30-mockup.md).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The transcript of at least one implement step that ran on a factory version containing 9801f31 has been read, and the notes say whether it delegated side work to subagents and whether it ran a live demo
- [ ] #2 That step's turn count is recorded in TASK-76's notes or this task's notes
- [ ] #3 If the agent did not follow either instruction, a follow-up task describes what it did instead
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
