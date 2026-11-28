---
id: TASK-2
title: 'Spike: factory SDK sessions as seen by vsagent, and SDK limits'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:51Z'
updated_date: '2026-11-28T07:23:02Z'
labels:
  - m1
  - spike
dependencies:
  - TASK-1
references:
  - _memory/knowledgeBase/reference/vsagent-integration.md
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The session runner design rests on facts read from vsagent's code but never observed: that a headless Agent SDK session in a linked worktree shows in vsagent under the parent project with live status, and what title it displays. Budget and turn limits on CLI-auth sessions are also unverified. Findings may change design section 7.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Record which title vsagent shows for a session whose first prompt starts with [factory], and whether ai-title overrides it
- [x] #2 Record whether the SDK's maxTurns and budget options work on CLI-auth sessions and what usage and total_cost_usd the result message carries
- [x] #3 Record whether claude -p behaves the same as query() for status visibility
- [x] #4 Findings written to _memory/knowledgeBase/reference/vsagent-integration.md and design section 7 updated
- [x] #5 A throwaway script runs an SDK query() with cwd set to a linked worktree of a scratch repo; vsagent's daemon sessions.list (over its JSON-RPC) shows it with the parent repo as repoRootPath and running then idle status
- [x] #6 The user confirms the sidebar view in VS Code; the agent hands this check to the user at the end of a turn rather than waiting inside one
- [x] #7 Record whether tools, allowedTools and disallowedTools restrictions hold under bypassPermissions
- [x] #8 Record what settingSources ['project'] loads (project CLAUDE.md, project settings) and what it leaves out compared with the default
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Sonnet agent in an isolated worktree builds spikes/sdk-visibility (outside the pnpm workspace) with the Agent SDK.
2. Scratch repo plus linked worktree under ~/.factory/spike; run haiku sessions there; observe vsagent daemon read-only via sessions.list over its JSON-RPC.
3. Probe tools/disallowedTools under bypassPermissions, settingSources, maxTurns and budget options, claude -p.
4. Orchestrator writes findings into vsagent-integration.md and design section 7; user confirms the sidebar.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Spike by a Sonnet subagent, branch worktree-agent-aaf7522f299fc1fa8 (0d04b3b), merged as 94080a9. SDK 0.3.332 / Claude Code 2.1.332, haiku, total spend about $0.05. Orchestrator checked the ai-title line in transcript 5436f2d6 and the commits in the scratch worktree.
Findings (detail in vsagent-integration.md "Observed in the spike" and design section 7):
- vsagent lists the worktree session under the main repo (repoRootPath), running while alive, done after exit; sessions.list takes 2-12 s, so factory must track status itself.
- Title shown is ai-title; the [factory] prefix is dropped. Naming by prompt prefix does not work.
- maxTurns and maxBudgetUsd work on CLI auth (error_max_turns, error_max_budget_usd) but stop one turn late. Tokens come from modelUsage; top-level usage can be zero.
- tools and disallowedTools hold under bypassPermissions; tools leaves MCP tools, so steps need explicit strict MCP config.
- settingSources [project,user] adds user MCP servers, 27 skills, plugins, agents and SessionStart hooks; omitted also adds claude.ai connectors.
- claude -p writes the same pid file; live status for -p not observed.
- SDK child is the bundled native claude binary; exits about 1 s after result.
Session ids for the sidebar check: 5436f2d6, 2eff3d4d (q1, q1b), 601e41df, 22372b7e, 2e51b1df, e0b8fe1f, b69d6a52 (CLI).
DoD: systemArchitecture.md and repoStructure.md need no change (spike only, spikes/ already described); design section 7 rewritten. No package tests changed; pnpm -r test unchanged from TASK-1 (core 2/2, daemon 1/1, web 1/1).
AC6 (user sidebar confirmation) is open.

[301b3d17-c2f8-4862-b67e-c7e7e545eb42] User confirmed the spike sessions in vsagent's sidebar under the scratch repo (2026-11-28).
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T07:11:34Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent
session: 301b3d17-c2f8-4862-b67e-c7e7e545eb42
starting: user approved start 2026-11-28; runs in parallel with TASK-1 (spike lives outside the workspace)

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Observed factory-style Agent SDK sessions in a linked worktree from vsagent's side: grouped under the main repo, running then done, ai-title replaces any prompt prefix, maxTurns/maxBudgetUsd work on CLI auth but stop one turn late, tool restrictions hold under bypassPermissions (MCP tools excepted), user setting sources add skills/plugins/hooks/MCP servers. Design section 7 and vsagent-integration.md updated; follow-ups added to TASK-7.
<!-- SECTION:FINAL_SUMMARY:END -->
