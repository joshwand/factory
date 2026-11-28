---
id: TASK-2
title: 'Spike: factory SDK sessions as seen by vsagent, and SDK limits'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:51Z'
updated_date: '2026-11-28T06:41:21Z'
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
- [ ] #1 Record which title vsagent shows for a session whose first prompt starts with [factory], and whether ai-title overrides it
- [ ] #2 Record whether the SDK's maxTurns and budget options work on CLI-auth sessions and what usage and total_cost_usd the result message carries
- [ ] #3 Record whether claude -p behaves the same as query() for status visibility
- [ ] #4 Findings written to _memory/knowledgeBase/reference/vsagent-integration.md and design section 7 updated
- [ ] #5 A throwaway script runs an SDK query() with cwd set to a linked worktree of a scratch repo; vsagent's daemon sessions.list (over its JSON-RPC) shows it with the parent repo as repoRootPath and running then idle status
- [ ] #6 The user confirms the sidebar view in VS Code; the agent hands this check to the user at the end of a turn rather than waiting inside one
- [ ] #7 Record whether tools, allowedTools and disallowedTools restrictions hold under bypassPermissions
- [ ] #8 Record what settingSources ['project'] loads (project CLAUDE.md, project settings) and what it leaves out compared with the default
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
