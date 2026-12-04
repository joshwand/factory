# Task state

## Current goal
m2 engine work toward the Studio pilot (TASK-24). Main line: TASK-30 (keep run
branches current with base), then TASK-31 (send back and abort of a live session),
then TASK-20 (web buttons for those), then TASK-24. Approve is done (TASK-64).

## Current mode
Factory builds its own tasks: a task assigned to @factory in "Up Next" starts a run
(implement on sonnet, review on opus, verify, evidence). The main session scopes
each task with the user first, then reviews the evidence and merges on the user's
approval; the user now approves runs with the web app's Approve button or
`factory approve <run-id>`, which merge and close the task (TASK-64). TASK-30 still
needs scoping with the user before it goes to "Up Next".

## Current status
- main is at 6ad8eb8 (TASK-64 approve merged as 42ae04e). Tests on merged main:
  core 574 passed + 3 skipped, daemon 198, web 221.
- factoryd runs from the main checkout at 6ad8eb8 on port 4747 (restarted
  2026-12-03 with `factory restart`; version and pid in ~/.factory/factoryd.json).
- Engine steps: worktree, prepare, implement, verify, review, fix (rounds through
  startRound, capped by review.maxFixRounds), evidence, and merge on approve
  (TASK-64). No sync step before verify yet (TASK-30); no send back or abort of a
  live session yet (TASK-31). Work the main session builds itself on a task branch
  is still merged by hand.
- The verify-factory skill's scratch launch is broken (TASK-66); the TASK-64 demos
  worked around it in a copy.
- The fix loop has only fake-runner tests; the first real fix round should be
  watched.
- Evidence pages show false "fail" rows when the verifier reports a pass without
  citing an artifact file (TASK-63). Seen on TASK-62 and TASK-13.
- The daemon test projects-sync "re-syncs when config.yml changes" is intermittent
  (seen in run 19's verify); not compared against the base commit.
- The web run page does not show rounds yet (TASK-29).
- Concurrency stays 1 until after the Studio pilot (projectScope.md).
- Older known gaps: a crash inside createRunWorktree before its path is saved
  blocks the rerun; global budgets/models are read once at factoryd start; a
  killed step's cost is not recorded.

## Next steps
1. Scope TASK-30 with the user (sync method, how the approve-time sync fits with
   TASK-31, whether conflict fixes count against maxFixRounds), record the
   decisions in the task, then assign it to @factory in "Up Next".
2. TASK-31, then TASK-20, then the TASK-24 pilot. TASK-63 and TASK-29 are
   candidates to run alongside.

## Action log
- 2026-12-03: TASK-64 (approve from web and CLI, carved out of TASK-31 and TASK-20) built by Sonnet agents, Opus review, one fix round, two live demos (about $1.49 Haiku); approved and merged 42ae04e; closed 6ad8eb8. TASK-66 filed. factoryd restarted on 6ad8eb8.
- 2026-12-03: TASK-13 fix loop (factory run 19; runs 17 and 18 aborted on "Not logged in") approved and merged ddf736b; closed 34f6483. Worktrees TASK-13-r1..r3 removed. factoryd restarted on 34f6483.
- 2026-12-02: merged and closed TASK-62 (rounds, 05b213f), TASK-61 (verify-factory skill, f9da266), TASK-12 (review step, a0c86ff), TASK-39 (factoryd transition log, e5c4f85), TASK-48 (diff at bottom of task page, 5d5d954), TASK-58 (abort and retry a blocked run, e5564dd), TASK-49 (turn counting, 2a8f45c).
- 2026-12-01: merged and closed TASK-54 (e0378e7), TASK-52 and TASK-55 (start --detach and restart, a5496f6), TASK-47 (questions section, 1a39520).
- 2026-12-01: TASK-15 verify step built (Sonnet, Opus review, one fix round), demonstrated on /tmp/task33-scratch (runs 17, 18), approved and merged 5c59802; closed. TASK-53 filed. TASK-14 merged d558e8d and closed. workingAgreements.md review heading renamed to Significant changes.
- 2026-12-01: Design corrected with the user: verify is one agent session that proves the task's requirements, checks regressions and working agreements, and packages the evidence; the repo owns how the app is exercised (design 8.3, 6aba9c3). TASK-15 renamed and reworded. TASK-14 built on task-14 (Sonnet, Opus review, one fix round), live-checked on /tmp/task33-scratch with FACTORY_HOME=/tmp/task14-home (port 4848); Pending Review.
- 2026-12-01: TASK-33 approved and merged (37e730b); closed. ask_operator tool, questions table, POST /api/runs/:id/reply, factory reply CLI, task page callout with reply box. Live demos in /tmp/task33-scratch with FACTORY_HOME=/tmp/task33-home (port 4848). TASK-44 filed (asdf backlog shim). The user's factoryd (pid in /tmp/factoryd-main.pid) still runs pre-TASK-33 code until restarted; migration 3 applies on restart.
- 2026-11-30: TASK-19 approved and merged (c433179); closed.
- 2026-11-30: TASK-19 built by Sonnet agents in three waves plus two fix rounds after two Opus reviews; browser-checked against run 1; Pending Review. TASK-42 (in-app transcript viewer) filed.
- 2026-11-30: TASK-18 approved after three review rounds and merged (e9bf4af); closed.
- 2026-11-30: TASK-18 round 2 (kanban, sorting) built on task-18-kanban; Opus review; Pending Review. workingAgreements.md rewritten to follow design section 8. TASK-41 filed.
- 2026-11-30: TASK-18 built by two Sonnet agents, Opus review, Sonnet fixes; merged 04a4f5b; Pending Review.
- 2026-11-30: TASK-17 merged (52b57e9) after user review in the browser; closed; workingAgreements.md added.
- 2026-11-28: design review decisions recorded; first dogfood run (TASK-38) merged be20d9b; TASK-39/40 filed; read-only UI slice (TASK-17/18/19) brought forward.
- 2026-11-28: TASK-27 live runs and restart tests passed; user confirmed vsagent; m1 complete.
- 2026-11-28: TASK-26 merged (briefs A f2176b0, B 2bc8181) and closed; factoryd now drives the engine.
- 2026-11-28: TASK-10/25/28/32 merged and closed (main 0d9d588 and the state commit after it).
- 2026-11-28: TASK-7/8/9 merged and closed; factoryd wired to WatcherManager (ee917da).
- 2026-11-28: TASK-3/4/5/6 merged and closed.
- 2026-11-28: TASK-1 scaffold and TASK-2 spike closed.
- 2026-11-27: research, design, backlog created; Studio renamed.
