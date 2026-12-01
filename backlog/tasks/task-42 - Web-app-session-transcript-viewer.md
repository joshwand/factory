---
id: TASK-42
title: 'Web app: session transcript viewer'
status: To Do
assignee: []
created_date: '2026-12-01T04:43:54Z'
updated_date: '2026-12-01T06:28:13Z'
labels:
  - later
  - web
dependencies:
  - TASK-19
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Show a step's Claude Code session transcript inside factory's task page instead of only linking to the jsonl file (user, 2026-11-30; design section 7 says showing transcripts in factory's own task view comes later). TASK-19 shows each step's transcript path as a file link. Factory finds the transcript by session id under ~/.claude/projects/*/<session-id>.jsonl and its subagents/ folder; it only reads there, never writes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A step on the task page opens its session transcript in the app: user and assistant messages, tool calls and tool results, in order
- [ ] #2 Subagent transcripts of the session are reachable from the parent session's view
- [ ] #3 factoryd reads transcripts only by session id from the Claude Code projects folder, never writes under ~/.claude, and a missing transcript shows a message instead of an error
- [ ] #4 Verified in a browser against a real factory run's implement session with screenshots in notes
- [ ] #5 factoryd serves a step's transcript through a token-protected API route, so the task page's transcript link is clickable (replacing the file:// link that browsers block from an http page)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
