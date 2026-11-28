---
id: TASK-28
title: Dev server lifecycle for verifiers
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:25Z'
updated_date: '2026-11-28T09:00:39Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-3
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 28000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Browser verification needs the project's dev server running from the worktree on a port that does not collide with the user's own server or other runs (design section 8).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Allocates a free port per run and substitutes it into the configured start command and URL
- [x] #2 Starts the server from the worktree, waits for the URL with a timeout, and stops its whole process group afterwards
- [x] #3 Server output is captured into the run directory
- [x] #4 Tests cover start, readiness timeout and cleanup
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged to main as 8e8ed68 (branch commit 81ce621). Code in packages/core/src/devserver/ (dev-server.ts, port.ts, errors.ts, dev-server.test.ts).
Evidence per criterion: #1 allocateFreePort binds 127.0.0.1:0 and substitutePort fills start and url (test "start, port substitution, 200 response and log capture"). #2 spawn with shell+detached from cwd, readiness polling with timeout, SIGTERM then SIGKILL to the process group (tests: readiness timeout with sleep 60, early exit code 3, stop kills server and its child, SIGKILL escalation when SIGTERM is ignored). #3 stdout/stderr appended to the caller-supplied logPath (asserted in the start test). #4 tests above.
Review note: after the leader is reaped, stop still SIGKILLs the group if members remain; safe because a pgid cannot be reused while any member is alive.
Not done: no retry when the server loses the port race after allocation (caller can catch DevServerEarlyExitError and retry). Proposed for later: optional readyTimeout on the agent-checklist verifier in factory.yml.
DoD: systemArchitecture.md gained a Dev server entry and repoStructure.md lists devserver/. Design section 8 matches the implementation; no design change needed.
Tests on main after merge: core "Test Files  13 passed | 1 skipped (14)" / "Tests  104 passed | 1 skipped (105)"; daemon "Tests  21 passed (21)"; web "Tests  1 passed (1)". pnpm -r build and pnpm typecheck clean.
<!-- SECTION:NOTES:END -->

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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added the dev server lifecycle for verifiers: startDevServer allocates a free loopback port per run, substitutes it into the configured start command and URL, starts the server from the worktree in its own process group with output captured to a log file, waits for an HTTP answer below 500 with a timeout (failing fast on early exit), and stops the whole group with SIGTERM then SIGKILL. Five tests cover start, timeout, early exit, cleanup of child processes and SIGKILL escalation. Follow-ups: no port-race retry; a configurable ready timeout in factory.yml is proposed. Not yet wired to a verifier (TASK-15).
<!-- SECTION:FINAL_SUMMARY:END -->
