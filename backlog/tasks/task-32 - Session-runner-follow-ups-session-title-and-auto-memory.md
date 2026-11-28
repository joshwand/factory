---
id: TASK-32
title: 'Session runner follow-ups: session title and auto memory'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T07:32:42Z'
updated_date: '2026-11-28T08:57:18Z'
labels:
  - m1
  - runner
dependencies:
  - TASK-7
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/vsagent-integration.md
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-7. The spike showed vsagent displays Claude's ai-title rather than the first prompt, so factory sessions are not recognisable by prompt prefix; a custom-title line would rank higher if Claude Code writes one. Separately, a worktree session's auto memory lands in the main repo's memory folder shared with the user's sessions, and the user decided to disable it for factory sessions (design section 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Send /rename <title> through the SDK runner and record whether Claude Code writes a custom-title line and vsagent shows it; if it works, the runner titles each step [factory] <task-id> <step>
- [ ] #2 Auto memory is disabled for factory sessions using Claude Code's real setting or flag (found in docs or the CLI, not guessed); a live test shows no memory file is written
- [ ] #3 Findings recorded in vsagent-integration.md and design section 7
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T08:57:18Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 5ca0e008-77c9-4fa3-a846-6c49fcb7aae3
starting: user approved parallel batch TASK-10/25/28/32 2026-11-28

---
<!-- COMMENTS:END -->
