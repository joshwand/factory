---
id: TASK-32
title: 'Session runner follow-ups: session title and auto memory'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T07:32:42Z'
updated_date: '2026-11-28T09:04:27Z'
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
- [x] #1 Send /rename <title> through the SDK runner and record whether Claude Code writes a custom-title line and vsagent shows it; if it works, the runner titles each step [factory] <task-id> <step>
- [x] #2 Auto memory is disabled for factory sessions using Claude Code's real setting or flag (found in docs or the CLI, not guessed); a live test shows no memory file is written
- [x] #3 Findings recorded in vsagent-integration.md and design section 7
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged to main as 201734d (branch commit d8b060c); the sdk-runner.test.ts import conflict with TASK-25 was resolved by keeping both imports.
Orchestrator change after review (in the merge commit): the runner no longer falls back to the /rename result when the step result is missing, so a query that ends after only the rename's result reports error_no_result instead of a false success. The test fakeQuery now answers /rename with its own result like the CLI, and a test covers the rename-only case.
Evidence: #1 live, the session jsonl has {"type":"custom-title","customTitle":"[factory] TASK-LIVE implement",...}; the runner titles every step [factory] <task-id> <step> (unit test). vsagent display not observed; it ranks custom-title above ai-title (vsagent packages/transcript/src/store.ts:459-464). #2 setting autoMemoryEnabled: false from the Agent SDK Settings type (sdk.d.ts, 0.3.332) passed via Options.settings; unit test asserts it; live: the agent reported no memory tool and ~/.claude/projects/<slug>/memory did not exist before or after. #3 recorded in vsagent-integration.md and design section 7.
Live spend: 3 Haiku sessions (cap 0.25 USD each): agent raw-SDK probe 0.0059825 USD; agent runner live test, cost not captured; orchestrator rerun of the live test on merged main (success, 4 custom-title lines, no memory dir), cost not captured.
DoD: systemArchitecture.md Session runner entry updated; repoStructure.md needs no change for this task. Design section 7 open question on naming resolved and the auto-memory mechanism named.
Tests on main: core "Test Files  15 passed | 1 skipped (16)" / "Tests  135 passed | 2 skipped (137)"; daemon "Tests  21 passed (21)"; web "Tests  1 passed (1)". pnpm -r build and pnpm typecheck clean.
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
Factory sessions are now titled [factory] <task-id> <step> by sending /rename as the first message of a streaming prompt; Claude Code writes the custom-title line itself, which vsagent ranks above ai-title. Auto memory is off for every session via the autoMemoryEnabled: false setting. Both verified live with Haiku; findings recorded in vsagent-integration.md and design section 7. A query that ends with only the rename's result is reported as error_no_result.
<!-- SECTION:FINAL_SUMMARY:END -->
