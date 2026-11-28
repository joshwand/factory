---
id: TASK-7
title: Session runner on the Agent SDK (core)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:39:37Z'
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
- [x] #1 SessionRunner interface plus an SDK implementation taking cwd, model, prompt, optional resume session id and limits
- [x] #2 First prompt line is [factory] <task-id> <step>: <title>
- [x] #3 Records session id, model, timings, turns, token usage, cost and exit reason to the store
- [x] #4 Turn, wall-clock and remaining-budget limits abort the query and report which limit was hit
- [x] #5 Structured final output is validated with a caller-supplied zod schema
- [x] #6 Unit tests use a fake SDK; one opt-in live test runs a tiny real session
- [x] #7 settingSources is set explicitly per design section 7, asserted by a test
- [x] #8 Passes maxTurns and the SDK budget option where the spike showed they work; factory's own limits remain the backstop
- [x] #9 The child process environment is built from an allowlist; ANTHROPIC_API_KEY is removed so CLI authentication is used
- [x] #10 Records the claude child pid per step so a restarted factoryd can find and stop orphans
- [x] #11 Sessions use setting sources project and user (design section 7), and each step records the sources it used
- [x] #12 MCP servers are passed explicitly per step with strict MCP config; a test asserts the user's MCP servers and claude.ai connectors are absent from the init message
- [x] #13 Token counts come from modelUsage and the exit subtype (error_max_turns, error_max_budget_usd, success) is recorded
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Sonnet subagent, branch worktree-agent-a7e7ddacfc8c82f7a (1b1c5e1, bc5d9fe), merged as fbebd5c. Orchestrator verification on main: pnpm -r build passes; pnpm -r test core 73 passed + 1 skipped (live), daemon 19, web 1; typecheck clean; orchestrator ran FACTORY_LIVE_TESTS=1 sdk-runner.live itself: 1 passed (haiku, about $0.005; agent run reported session 5ebe8d01, init mcp_servers []).
Child pid via the SDK spawnClaudeCodeProcess option. Structured output via outputFormat json_schema (draft-7 target required). Turn backstop = maxTurns + 1.
DoD: systemArchitecture.md and repoStructure.md updated; design section 7 matches (remaining-budget computation belongs to the engine).
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T07:32:43Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 301b3d17-c2f8-4862-b67e-c7e7e545eb42
starting: user approved parallel batch TASK-7/8/9 2026-11-28

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
SessionRunner interface and Agent SDK implementation: explicit settings sources and strict empty-by-default MCP, allowlisted env without ANTHROPIC_API_KEY, SDK and factory-side limits, child pid recording, metrics from modelUsage, structured output validated against a caller zod schema. 17 fake-SDK tests and an opt-in live test.
<!-- SECTION:FINAL_SUMMARY:END -->
