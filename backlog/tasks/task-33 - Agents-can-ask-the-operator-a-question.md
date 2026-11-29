---
id: TASK-33
title: Agents can ask the operator a question
status: To Do
assignee: []
created_date: '2026-11-29T02:31:53Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-26
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
An unattended agent that hits a material decision, an unexpected scope change or a missing precondition currently has two bad options: guess, or narrow the task to what it can finish. The user wants any agent step to be able to stop and ask instead (design section 6, operator questions). Kept deliberately small: no new workflow state or view; the run waits like any run awaiting the human.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn
- [ ] #2 After that turn the step ends, the run waits in awaiting-human, and the question is stored on the run and added as a task comment
- [ ] #3 A reply resumes the same session with the reply as the next prompt (CLI command for now; the web app uses the same path later)
- [ ] #4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task
- [ ] #5 Demonstrated once live: a session asks, the reply resumes it, and the run continues
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
