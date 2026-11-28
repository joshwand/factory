---
id: TASK-27
title: 'Engine: restart resume and first live run'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:24Z'
updated_date: '2026-11-28T09:39:13Z'
labels:
  - m1
  - engine
dependencies:
  - TASK-26
  - TASK-9
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/vsagent-integration.md
ordinal: 27000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Third engine slice: prove the m1 pipeline on a real repo and that a restart mid-step recovers without two drivers (design sections 6 and 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Killing factoryd mid-implement and restarting stops any orphaned claude child, then resumes the step's session with a note to check git status for partial edits
- [x] #2 Demonstrated on a scratch repo: assigning a task to @factory in Up Next produces a commit on the run branch and the task in Pending Review (run record in notes)
- [ ] #3 The session shows in vsagent under the scratch repo (user confirms)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Live run 2026-11-28 on scratch repo /tmp/factory-scratch (Backlog.md, statuses To Do / Up Next / In Progress / Pending Review / Done) with FACTORY_HOME=/tmp/factory-scratch-home, factoryd built from main 890bd36.
#1 restart, two Haiku runs, each SIGKILLed (kill -9 on the factoryd pid read from factoryd.json, command line confirmed) a few seconds into implement:
- Run 2 (TASK-2): the claude child 10046 outlived factoryd for at least 2 s but had exited before the restart about 10 s later; log "orphan check {stepId:8, pid:10046, action:gone}". The engine marked step 8 interrupted and ran step 9 resuming the same session 0a55631c...; its transcript contains "previous turn of this step was interrupted. Run `git status` to check for partial edits before continuing." Step 9 done (27 turns, $0.0154), 5 commits on factory/TASK-2-r1, task Pending Review.
- Run 3 (TASK-3): restarted immediately after the kill; log "orphan check {stepId:13, pid:11706, action:terminated, command: .../claude-agent-sdk-darwin-arm64/claude --output-format stream-json ...}". Step 13 interrupted, step 14 resumed session 647653f5... and finished (14 turns, $0.0123), 5 commits on factory/TASK-3-r1, task Pending Review.
#2 demonstration: Sonnet run (TASK-4, "Add a word count CLI", created in Up Next with -a @factory). Run 4 claim, worktree, prepare, implement done (session f5017b1b-7530-404c-b628-17207ba2ea5c, 5 turns, 11.2 s, $0.1423), commit 420ae8a on factory/TASK-4-r1 (README.md, wc.js, wc.test.js), task Pending Review, notes "Session f5017b1b...: Changed / Verified / Left". Independently checked in the worktree: `echo "a b" | node wc.js` prints `1 2 4`; npm test "tests 3, pass 3, fail 0". Earlier Haiku run 1 (TASK-1) also completed unattended: commit 6f93bd5, $0.0078.
Findings: transcripts are stored under ~/.claude/projects/<slug of the worktree path> (e.g. -private-tmp-factory-scratch-home-worktrees-factory-scratch-TASK-2-r1), each with custom-title lines. Gaps: the cost of an interrupted step is lost (cost_usd stays null, so the run budget undercounts after a kill); interrupted steps keep their child pid, so every later start re-checks it (harmless, logged as gone).
Spend: Haiku $0.0078 + $0.0154 + $0.0123 recorded, plus unrecorded partial cost of the two killed steps; Sonnet $0.1423.
#3 waits on the user confirming vsagent shows the sessions under the scratch repo.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T09:20:20Z

---

executor: claude orchestrator (Opus), run directly
session: 5ca0e008-77c9-4fa3-a846-6c49fcb7aae3
starting: user approved 2026-11-28; scratch repo /tmp/factory-scratch, temp FACTORY_HOME, Haiku for the restart test, Sonnet for the demonstration run

---
<!-- COMMENTS:END -->
