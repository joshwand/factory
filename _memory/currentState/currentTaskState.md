# Task state

## Current goal
Build the read-only web slice (TASK-18 board, TASK-19 task page; TASK-17 HTTP API
done) so dogfood runs can be reviewed in the app, then continue m2 starting with TASK-33.

## Current mode
TASK-14 (evidence bundle) and TASK-15 (verify step) done and merged (d558e8d, 5c59802). Next candidates: TASK-12 (review step), TASK-53 (stray files after implement), TASK-39 (factoryd log). The user's factoryd still runs a pre-TASK-14 build and needs a restart (the permission classifier blocked the agent from stopping it).

## Current status
- m1 complete. The design was reworked on 2026-11-28 (verification plan, human
  review loop, operator questions, project-specific driver, Codex reviewer runner,
  human intervention flows, multi-project, mermaid diagrams); see design sections
  6 to 9 and projectScope.md.
- Dogfooding works: this repo has factory.yml and is registered in ~/.factory.
  Run 1 delivered TASK-38 unattended (76 s, $0.29); evidence in
  ~/.factory/runs/1/evidence/evidence.md; merged as be20d9b. Run 1's store state
  is still awaiting-human (no approve flow yet); its worktree and branch were
  removed by hand.
- TASK-18 merged (main 04a4f5b plus docs 62e043b): factoryd serves the web app
  (board landing page, runs view, live updates); review record in the task notes,
  screenshots in _memory/knowledgeBase/evidence/TASK-18/. User decisions
  2026-11-30: the board lists every task; TASK-19 renders evidence.md with marked
  plus DOMPurify.
- factoryd is running from the main checkout at b373a82 (pid in
  /tmp/factoryd-main.pid). Start it with
  `node packages/daemon/dist/cli.js start` from the repo (PATH with asdf shims);
  its log does not record run transitions yet (TASK-39), so watch state.db events.
- TASK-17 done, merged 52b57e9: JSON API and SSE on 127.0.0.1:4747, token in
  factoryd.json, `factory open` sets a per-port cookie; `/` returns 404 until TASK-18
  serves the web app (systemArchitecture.md, HTTP API bullet). Branch
  factory/TASK-38-r1 was recreated at caba81f so run 1's diff is served.
- Process rule (user, 2026-11-29): every task ends with a review record in the task
  notes before reporting in chat; see _memory/basicTruths/workingAgreements.md.
- Tests on main: core 164 passed + 2 skipped, daemon 76, web 61.
- Concurrency stays 1 until after the Studio pilot (projectScope.md).
- Known gaps: a crash inside createRunWorktree before its path is saved blocks the
  rerun; global budgets/models are read once at factoryd start; the backlog check
  runs only after a successful session; a killed step's cost is not recorded.
- Studio's main checkout was on branch task18-1-entity-field-tools when last checked.

## Next steps
1. TASK-19 (task page) via subagents in worktrees, verified against run 1; the
   /p/<slug>/t/<id> route in packages/web is a stub waiting for it; render
   evidence.md with marked plus DOMPurify (user decision). Playwright for screenshots is installed at /tmp/task18-shots
   (the chrome-devtools MCP timed out).
2. Then m2: TASK-33, TASK-34, then TASK-12 and TASK-14, plus TASK-39 and TASK-40.

## Action log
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
