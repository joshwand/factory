---
id: TASK-7
title: Session runner on the Agent SDK
status: To Do
assignee: []
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:23:02Z'
labels:
  - m1
  - runner
dependencies:
  - TASK-2
  - TASK-4
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/vsagent-integration.md
ordinal: 7000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Agent steps run as Claude Code sessions that the user can watch in vsagent. Each step is one query() closed at step end, behind an interface so a vsagent-daemon runner can be added (design section 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 SessionRunner interface plus an SDK implementation taking cwd, model, prompt, optional resume session id and limits
- [ ] #2 First prompt line is [factory] <task-id> <step>: <title>
- [ ] #3 Records session id, model, timings, turns, token usage, cost and exit reason to the store
- [ ] #4 Turn, wall-clock and remaining-budget limits abort the query and report which limit was hit
- [ ] #5 Structured final output is validated with a caller-supplied zod schema
- [ ] #6 Unit tests use a fake SDK; one opt-in live test runs a tiny real session
- [ ] #7 settingSources is set explicitly per design section 7, asserted by a test
- [ ] #8 Passes maxTurns and the SDK budget option where the spike showed they work; factory's own limits remain the backstop
- [ ] #9 The child process environment is built from an allowlist; ANTHROPIC_API_KEY is removed so CLI authentication is used
- [ ] #10 Records the claude child pid per step so a restarted factoryd can find and stop orphans
- [ ] #11 Sessions use setting sources project and user (design section 7), and each step records the sources it used
- [ ] #12 MCP servers are passed explicitly per step with strict MCP config; a test asserts the user's MCP servers and claude.ai connectors are absent from the init message
- [ ] #13 Token counts come from modelUsage and the exit subtype (error_max_turns, error_max_budget_usd, success) is recorded
- [ ] #14 Try sending /rename <title> through the SDK and record whether a custom-title line appears and vsagent shows it; adopt it if it works
- [ ] #15 Claude Code auto memory is disabled for factory sessions (find the real setting or flag; verify no memory file is written)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
