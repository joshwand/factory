---
id: TASK-17
title: HTTP API and live events
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-30T06:49:57Z'
labels:
  - m3
  - api
dependencies:
  - TASK-10
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The web app needs read access to projects, runs, steps, diffs and evidence, actions for decisions, and live updates (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 factoryd serves a JSON API on 127.0.0.1 for projects, tasks, runs, steps, sessions, review findings, diff and evidence files
- [x] #2 Server-sent events stream run and step changes
- [x] #3 Evidence files are served only from inside FACTORY_HOME/runs (path traversal tested)
- [x] #4 API tests run against a temporary store
- [x] #5 Every request carries a token from factoryd.json, and Host and Origin are checked, so other local web pages cannot trigger actions
- [x] #6 factoryd.json gains the port
- [x] #7 Every task and question is addressed by project and task ID; task IDs repeat across projects
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. HTTP server on node:http (no new deps) in packages/daemon, bound to 127.0.0.1 on config webPort; started by factoryd after the engine, stopped via a shutdown callback. factoryd.json gains port and token (random per start).
2. Auth (user decision 2026-11-28, option 1a): `factory open` opens http://127.0.0.1:<port>/?token=...; factoryd exchanges it for an HttpOnly SameSite=Strict cookie and redirects to the bare URL. Every /api request needs the cookie or Authorization: Bearer <token>. Host must be 127.0.0.1:<port> or localhost:<port>; Origin, when present, must match; missing Origin allowed only for GET/HEAD.
3. Store gains an in-process change listener (runs, steps, events writes) so SSE pushes without polling.
4. GET routes keyed by project slug and task id: /api/projects, /api/projects/:slug/tasks, /api/projects/:slug/tasks/:taskId (with runs), /api/runs, /api/runs/:id (steps with session metrics, findings, decisions), /api/runs/:id/diff (diffRun; typed branch-missing error), /api/runs/:id/evidence/<path>, /api/events (SSE).
5. Evidence served only after realpath containment under FACTORY_HOME/runs/<id>/evidence; tests for ../, encoded traversal, absolute paths and outward symlinks.
6. API tests against a temporary store and home.
7. Update systemArchitecture.md, repoStructure.md and design section 9 for any deviation.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-28: brought forward with TASK-18 and TASK-19 as a read-only slice for dogfooding.

## Review record (2026-11-29)

Branch `worktree-agent-aa79c894bc14dfb86`, 6 commits on main 9e65bb0, not merged:
81598f9 Store.onChange; 1f1e36a JSON API, token, Host and Origin; 8f7d11c diff, evidence, SSE; c737159 docs; abf5caf review fixes; 0393b3b diff from fork point. 24 files, +1967 -31.

### What changed, from your side
- `factory start` now also serves an API on 127.0.0.1:4747 (config `webPort`). factoryd.json gains `port` and `token` and is written mode 0600.
- New command `factory open [--print]`: opens `http://127.0.0.1:<port>/?token=<t>`, which sets cookie `factory_token_<port>` (HttpOnly, SameSite=Strict) and redirects to `/`.
- `/` itself answers 404 JSON `no-web-app` until TASK-18 serves the app.

### Evidence per acceptance criterion
Test file key: S = packages/daemon/src/http/server.test.ts, L = packages/daemon/src/http/live-routes.test.ts, C = packages/core/src/store/store-change.test.ts, G = packages/core/src/git/worktrees.test.ts.
Live = standalone server (built dist) on a `.backup` copy of ~/.factory/state.db with the real ~/.factory/runs/1/evidence, run 2026-11-29; output excerpts below.

- #1 JSON API for projects, tasks, runs, steps, sessions, findings, diff, evidence.
  Routes: `/api/projects`, `/api/projects/:slug/tasks`, `/api/projects/:slug/tasks/:taskId`, `/api/runs?project=&state=`, `/api/runs/:id` (steps with session metrics, findings, decisions), `/api/runs/:id/diff`, `/api/runs/:id/evidence`, `/api/runs/:id/evidence/<path>`.
  Tests: S "read routes" (5 tests); L "GET /api/runs/:id/diff" (3); L "evidence" (5).
  Live: run 1 = TASK-38 awaiting-human, steps claim/worktree/prepare/implement all done, cost 0.2926. Run 1 diff from the API equals `git diff --numstat 878227a caba81f`, 7 files line for line (3/0 repoStructure.md, 2/1 theTechContext.md, 1/2 currentTaskState.md, 6/5 db.ts, 1/0 index.ts, 49/0 sqlite-warning.test.ts, 44/0 sqlite.ts).
  Deviation: there is no sessions table (session metrics are step columns), so "sessions" are served as fields on each step.
- #2 SSE streams run and step changes.
  `/api/events`, messages `run`, `step`, `event` with row summaries; `?project=` and `?run=` filters; 15 s heartbeat.
  Tests: L "GET /api/events" (6); C "Store.onChange" (4: delivery after the outermost commit, none on rollback, a throwing listener does not break the write, no event for an empty step patch).
  Live: received `event: run` {"id":1,"projectSlug":"factory","taskId":"TASK-38","state":"awaiting-human",...} and `event: step` {"id":1,"runId":1,"role":"claim","state":"done",...}; client count 1, then 0 after disconnect.
- #3 Evidence only from inside FACTORY_HOME/runs, traversal tested.
  Containment: decode once, reject NUL and backslash, realpath root and target, regular file strictly under runs/<id>/evidence, else 404. Served with nosniff and `Content-Security-Policy: ... sandbox`; html is served as text/plain.
  Tests: L "answers 404 for every path outside the evidence root, missing, or not a regular file" (../, %2e%2e%2f, double-encoded, absolute, backslash, outward file symlink, outward directory symlink, directory, missing) and L "rejects traversal in the containment check itself, independent of URL normalisation".
  Live: evidence.md 200 text/markdown; `..%2f..%2fstate.db` 404, `..%252f..%252fconfig.yml` 404, `%2fetc%2fpasswd` 404, `%2e%2e/%2e%2e/config.yml` 400 (the URL parser turns it into /api/runs/config.yml, an invalid run id; no file read).
- #4 API tests against a temporary store: every S and L test uses a mkdtemp home and its own state.db.
- #5 Token on every request; Host and Origin checked.
  Tests: S "auth" (6) and "Host and Origin checks" (3), including a cookie named for another port being rejected.
  Live: no token 401, Host evil.com 421, Origin http://evil.com 403, `/?token=` 303 with Set-Cookie.
  Not verified: `factory open` opening a real browser (the test injects the launcher), and the server inside a real running factoryd.
- #6 factoryd.json gains the port: S "records port and token in factoryd.json and closes the server on shutdown" (real startFactoryd on a temp home). Older files without port/token still parse.
- #7 Addressed by project and task id: task routes are `/api/projects/:slug/tasks/:taskId`; S "lists a project's tasks with hold and open run, keeping projects apart" and "shows one task per project with its runs" use the same TASK id in two projects.
  Not covered: questions do not exist in the store yet (later task), so no question routes.

### Definition of Done
- #1 systemArchitecture.md gains an HTTP API bullet and the new startup order; repoStructure.md lists daemon `src/http/` and `open.ts`.
- #2 factory-design.md section 9 records the cookie auth (your decision, 2026-11-28) and the SSE message kinds. The fork-point diff is an implementation detail, recorded in systemArchitecture.md only.
- #3 `pnpm -r test` on the branch, 2026-11-29: core "Tests 160 passed | 2 skipped (162)", daemon "Tests 58 passed (58)", web "Tests 1 passed (1)". `pnpm -r typecheck`: Done for core, daemon, web.

### Changes you did not ask for
- `diffRun` (core) takes an optional `baseSha`; the diff route passes the run's fork point. Without it, a run already merged into base (run 1) shows an empty diff. Found by the live check; test G "still shows the run's changes after the branch is merged into base, given its fork point".
- Recreated branch `factory/TASK-38-r1` at caba81f (you approved) so run 1's diff can be served.
- Store `update()` returns whether it wrote; `startFactoryd` takes a `webPort` option (tests use 0); 409 codes `branch-missing`, `project-unavailable`, `base-branch-missing`.
- The HTTP server binds before `engine.start()`, so a taken port fails startup before any run work.

### Review done
An independent review of part A (Sonnet) found no auth bypass, token leak or shutdown hang. Acted on: per-port cookie name, bind before the engine, empty step patch event. Not acted on: pid reuse in `factory open` (already covered, isLiveInstance also matches the factoryd command line), `localhost` resolving to ::1 (browsers fall back to 127.0.0.1).

### Open items
- An SSE client that reconnects gets no replay of missed changes; Last-Event-ID is ignored.
- Acceptance criteria are left unchecked for your review.

### Live factoryd check (2026-11-30, for user review before merge)
factoryd started from the branch build (`node packages/daemon/dist/cli.js start` in the worktree), pid 25711, version 0393b3b, port 4747; log: "factoryd started {pid 25711, version 0393b3b, port 4747, orphansChecked 0}". factoryd.json has pid, version, startedAt, port 4747 and a 43-char token, mode -rw-------.
With the bearer token, /api/projects returned the factory project with openRuns {total 1, byState {awaiting-human 1}}; without it, 401.
`factory open --print` printed http://127.0.0.1:4747/?token=<token>; `factory open` exited 0 and opened that URL in the default browser. What the browser showed is for the user to confirm (AC #5 browser path).
factoryd is left running for the review; stop it with `factory stop` or kill pid 25711.

### Approval and merge (2026-11-30)
User reviewed in the browser against the live factoryd and approved ("lgtm, stop and merge"). factoryd stopped cleanly (factoryd.json removed, port 4747 free). Merged into main as 52b57e9 (--no-ff). On main after merge: core "Tests 160 passed | 2 skipped (162)", daemon "Tests 58 passed (58)", web "Tests 1 passed (1)"; typecheck Done for all three.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
factoryd now serves a read-only JSON API and SSE stream on 127.0.0.1:<webPort> (default 4747) for projects, tasks (by project slug and task id), runs, steps with session metrics, findings, decisions, run diffs and evidence files. Auth: per-start token in factoryd.json (mode 0600); `factory open` exchanges it for an HttpOnly SameSite=Strict cookie named per port; Host and Origin are checked on every request. Evidence is served only after realpath containment under FACTORY_HOME/runs/<id>/evidence. Store gained an onChange listener that feeds SSE after commit. Run diffs start from the run baseSha so merged runs still show their changes.
Verified by tests (core 160 + 2 skipped, daemon 58, web 1), a live check on a copy of the real store, and the user in a browser against factoryd built from the branch. Merged as 52b57e9.
Follow-ups not filed: SSE has no replay on reconnect (Last-Event-ID ignored); no question routes until questions exist in the store; `/` returns 404 until TASK-18 serves the web app.
<!-- SECTION:FINAL_SUMMARY:END -->
