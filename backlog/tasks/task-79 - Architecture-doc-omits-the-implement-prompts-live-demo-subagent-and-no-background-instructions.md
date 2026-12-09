---
id: TASK-79
title: >-
  Architecture doc omits the implement prompt's live-demo, subagent and
  no-background instructions
status: To Do
assignee: []
created_date: '2026-12-09T05:11:10Z'
labels: []
dependencies: []
references:
  - spikes/evidence-format/run-30-mockup.md
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-76 added two instructions to the implement and fix prompts: leave live app demos to the verify step, and delegate side work to subagents. Its notes say systemArchitecture.md needed no change because only prompt text changed, but the implement entry in _memory/basicTruths/systemArchitecture.md (around line 581) lists what the implement prompt contains, so it is now out of date. The list also already lacked the earlier instruction not to leave background work running. Found by the evidence-format cross-check of run 30 (spikes/evidence-format/run-30-mockup.md).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The implement entry in systemArchitecture.md names the live-demo instruction, the subagent instruction and the no-background instruction
- [ ] #2 The fix step's description in systemArchitecture.md names the same instructions where the fix prompt carries them
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
