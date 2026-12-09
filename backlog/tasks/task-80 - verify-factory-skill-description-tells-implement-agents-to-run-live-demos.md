---
id: TASK-80
title: verify-factory skill description tells implement agents to run live demos
status: To Do
assignee: []
created_date: '2026-12-09T05:11:11Z'
labels: []
dependencies: []
references:
  - .claude/skills/verify-factory/SKILL.md
ordinal: 74000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Since TASK-76 the implement and fix prompts tell the agent to leave live app demos to the verify step unless a criterion can only be checked that way while coding. The verify-factory skill description (.claude/skills/verify-factory/SKILL.md line 3) still says: 'Use it to prove a change to packages/daemon, packages/core or packages/web works in the real app'. An implement agent that loads the skill gets the opposite instruction. Found by the evidence-format cross-check of run 30 (spikes/evidence-format/run-30-mockup.md).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The skill description says the implement and fix steps leave live demos to the verify step unless a criterion can only be checked that way while coding
- [ ] #2 The verify step and hand-run checks still find the skill from its description
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
