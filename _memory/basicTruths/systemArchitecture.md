# System architecture

The planned architecture is in
[factory-design.md](../knowledgeBase/designs/factory-design.md) sections 3 to 11.
This file records implemented behavior; keep approved plans in the design doc.

Implemented so far: library modules in `packages/core` and the `factoryd` process
with its `factory` CLI in `packages/daemon`. A running factoryd watches every valid
project in `config.yml`, queues runs (state `queued`) for triggered tasks, and its
run engine takes each run through claim, worktree, prepare and implement to
awaiting-human. factoryd also serves a read-only HTTP API with live events and
the web app's board and runs views. There is no verify or review step yet.

- **Config** (`config/`): `FACTORY_HOME` (default `~/.factory`) is created with a
  default `config.yml` on first use and never overwritten. Global config fields:
  `projects` (paths), `webPort` (4747), `concurrencyLimit` (1), `models`, `budgets`.
  A project is loaded from its main checkout: `factory.yml` at the root plus the
  Backlog.md config (its `auto_commit` is read into `LoadedProject.autoCommit`)
  found at `backlog.config.yml`, `backlog/config.yml` or
  `.backlog/config.yml` (honouring `backlog_directory`). Every `statusMap` value must
  be one of the project's statuses. An invalid project comes back disabled with typed
  errors naming file and field; other projects still load. Per-project `models` and
  `budgets` are not merged with the global ones by the loader.
- **Store** (`store/`): one SQLite file, WAL, foreign keys on, migrations tracked in
  `PRAGMA user_version`. Timestamps are epoch milliseconds. Tables: projects,
  task_snapshots, runs, steps (session metrics are columns on steps; no sessions
  table), review_findings, decisions, events, held_writes. A run is open unless its
  state is `done` or `aborted`; run and step states are free text.
- **Git** (`git/`): every operation runs under `mainCheckoutMutex` keyed by the
  checkout's realpath. Run worktrees are `<home>/worktrees/<slug>/<task>-r<n>` on
  branch `factory/<task>-r<n>`. `mergeRun` merges `--no-ff` in a detached temporary
  worktree under `<home>/tmp/`, then fast-forwards the main checkout only when it is
  on base and has no tracked changes. Otherwise it returns `waiting` (main not on
  base, dirty, or an untracked file would be overwritten) and keeps the merge commit
  at `refs/factory/pending-merge/<branch>`; a conflict leaves the main checkout
  untouched and returns the conflicted files. The main checkout's branch is never
  switched.
- **Backlog adapter** (`backlog/`): runs the `backlog` CLI (resolved once as the
  binary next to `process.execPath`, with `ASDF_NODEJS_VERSION` and `BACKLOG_CWD`
  set, so it works from any cwd) against a project's main checkout, every call under
  `mainCheckoutMutex` keyed by the checkout's realpath (the same key as the git
  module). Reads parse `task list --json` and `task view --json` (schemaVersion 1,
  extra fields tolerated). Writes (status, assignees, comment, append notes, final
  summary) go through `task edit`, which has no JSON output. A lock collision is
  recognised by a non-zero exit plus the CLI's documented "is being modified by
  another process" text, because the CLI offers no structured signal, and retried
  with exponential backoff and jitter (8 attempts). Before each write the adapter
  checks the checkout's branch; off base, the write goes to a `WriteQueue` (only an
  in-memory implementation so far) and is replayed in order, ahead of new writes,
  once the checkout is back on base. A detached HEAD is an error.
- **Session runner** (`runner/`): `SessionRunner` interface and `SdkSessionRunner`
  over `@anthropic-ai/claude-agent-sdk` 0.3.332. Options always passed: `cwd`,
  `model`, `permissionMode: bypassPermissions` with `allowDangerouslySkipPermissions`,
  `settingSources: ['project','user']`, `mcpServers` (default none) with
  `strictMcpConfig: true`, an allowlisted `env` (the SDK's `env` replaces the child
  environment; `ANTHROPIC_API_KEY` is always dropped), `maxTurns`, `maxBudgetUsd`, an
  `AbortController`, and `spawnClaudeCodeProcess` so the runner spawns the child
  itself and records its pid on the step (cleared at step end). Optional: `resume`,
  `tools`, PreToolUse `hooks`, and `outputFormat` with a draft-7 JSON schema from the
  caller's zod schema (the CLI rejects zod's default 2020-12 schema); the result's
  `structured_output` is validated, with a fenced json block as fallback. Every session
  also gets `settings: {autoMemoryEnabled: false}`, and its prompt is a streaming
  input whose first user message is `/rename [factory] <task-id> <step>` (Claude Code
  answers it locally with its own result and writes a `custom-title` transcript
  line), followed by the step prompt; the stream stays open until a second result
  arrives. The step's result is the second result; a query that ends with only the
  rename's result is `error_no_result`. Assistant messages before the first result
  are not counted as turns. An optional `signal` aborts the
  query; the result is `exitSubtype: factory_aborted` (`FACTORY_ABORTED_SUBTYPE`),
  `isError`, no limit hit, and the step's child pid is kept. Factory's
  own wall-clock limit and a turn limit (SDK limit + 1) abort the query. Metrics come
  from the result message, tokens summed over `modelUsage`. The runner never sets a
  step's state; the engine owns it. A structured-output step uses extra turns for
  the output tool call.
- **factoryd and CLI** (`packages/daemon`): `factory start|stop`, `projects
  add|list|remove`, `worktrees prune [--max-age]`. State is `FACTORY_HOME/state.db`;
  `factoryd.json` {pid, version, startedAt, port, token} is written atomically and a second start
  is refused while a live factoryd holds it (pid alive and `ps` command line matches
  factoryd). The version is the factory repo's short git sha (+`-dirty`), resolved
  at start. SIGTERM/SIGINT mark running steps interrupted (keeping their child pid),
  run registered shutdown callbacks within 10 s, remove `factoryd.json` and exit. On
  start, interrupted or running steps' child pids are signalled only if alive and the
  command line is the SDK's claude binary (`claude-agent-sdk` and
  `--output-format stream-json`). `projects add/remove` edit `config.yml` through the
  yaml Document API, keeping comments; a config watcher reloads it on change and
  publishes the result. Logs: `FACTORY_HOME/logs/factoryd.log` and stdout. Prune
  uses a terminal run's `updated_at` as its end time.
- **HTTP API** (`packages/daemon/src/http/`): factoryd starts it after
  `engine.start()` on 127.0.0.1 at config `webPort` (tests pass 0), then rewrites
  `factoryd.json` (mode 0600) with `port` and a fresh random `token` (32 bytes,
  base64url) per start. Every request must have Host `127.0.0.1:<port>` or
  `localhost:<port>` (else 421) and, if it sends Origin, a matching origin (else
  403); methods other than GET and HEAD need Origin. `/api/*` needs the token as
  `Authorization: Bearer` or the `factory_token_<port>` cookie (HttpOnly, SameSite=Strict),
  compared in constant time; otherwise 401. `/?token=<t>` sets the cookie and
  redirects to `/`; `factory open [--print]` builds that URL from `factoryd.json`.
  Any other non-`/api` GET or HEAD is the web app (`static.ts`): a regular file
  from `@factory/web`'s `dist/` (option `webDistDir`; default resolved from the
  module path as `../../../web/dist`), else `index.html` so client routes survive a
  reload; containment reuses the evidence route's `openEvidenceFile`; no token is
  needed; `index.html` is `no-cache`, `assets/*` immutable. With no built
  `index.html`, `/` answers 404 `no-web-app`. Each project in `/api/projects` has
  `watcher`: `running` (the `backlog --watch` child is alive), `down` (stopped or in
  restart backoff) or `not-watched` (no watcher, or the project is disabled), from
  `WatcherManager.statusOf(path)` and `ProjectWatcher.childAlive`. Each project also has
  `statuses` (Backlog config order) and `doneStatus` (factory.yml `statusMap.done`),
  from a registry `syncProjects` refills on every sync (empty and null when disabled). Routes, all GET
  (HEAD answered by the GET handler, errors as `{error:{code,message}}`):
  `/api/projects`, `/api/projects/:slug/tasks`, `/api/projects/:slug/tasks/:taskId`,
  `/api/runs?project=&state=`, `/api/runs/:id`, `/api/runs/:id/diff`,
  `/api/runs/:id/evidence`, `/api/runs/:id/evidence/<path>`, `/api/events`.
  The diff route runs `diffRun` in the project's main checkout with the run branch
  and a base branch from an injectable resolver (default: `baseBranch` from the
  project's factory.yml via `loadProject`), starting from the run's `baseSha` when
  set so a run already merged into base still shows its changes; a missing main
  checkout gets 409 `project-unavailable`; a run with no branch, or whose
  `refs/heads/<branch>` fails `rev-parse --verify`, gets 409 `branch-missing`
  (`project-unavailable` and `base-branch-missing` are also 409). Evidence lives in
  `FACTORY_HOME/runs/<id>/evidence`; the listing walks regular files only (symlinks
  skipped; a missing folder lists nothing). A file request decodes each path
  segment once, rejects NUL and backslash, `realpath`s root and target, and serves
  only a regular file strictly inside the root, streamed from an open handle, with
  a content type by extension (HTML as text/plain, unknown as octet-stream),
  `X-Content-Type-Options: nosniff` and a `sandbox` CSP. Anything else is 404
  without saying why. `/api/events` is SSE: each committed store change from
  `Store.onChange` becomes an `event: run|step|event` message with JSON data (run:
  id, projectSlug, taskId, state, outcome, updatedAt; step: id, runId, role, state,
  model, costUsd, endedAt; event: id, runId, projectSlug, taskId, with `id:` set to
  the store event id; project: kind, id, slug, sent when a project's warnings,
  `last_error` or `enabled` actually change), filtered by `?project=<slug>` and `?run=<id>`. A heartbeat
  comment goes out every 15 s (`SSE_HEARTBEAT_MS`). Client disconnect or server
  close unsubscribes and ends the stream; `sseClientCount()` reports open streams.
  There is no replay of missed changes on reconnect (`Last-Event-ID` is ignored).
- **Web app** (`packages/web`): React, built by Vite to static files that factoryd
  serves. A small History API router: `/` board (landing page), `/p/<slug>` board
  for one project, `/runs` and `/runs?project=<slug>` runs view;
  `/p/<slug>/t/<id>` is a stub until TASK-19. The board is a kanban
  (`src/lib/kanban.ts`): one lane per project, one column per status from that
  project's Backlog config in config order, plus an "Other status" column when a
  task's status is not listed. Each lane shows the project's warnings (disabled
  with `lastError`, watcher down or not watched, every store warning such as
  `auto-commit` and `main-off-base`). Cards show a priority badge (high and medium
  only), the hold and the open run. Within each column, tasks whose open run waits
  on the human come first under every sort; the rest follow `?sort=` (`backlog`
  default: Backlog ordinal, nulls last; `priority`; `updated`: the task's own
  Backlog updatedAt, then createdAt, then the snapshot time; anything else gives
  the default), task number breaking ties; the Board link keeps the last sort. The column named by the project's `doneStatus` shows every
  task with an open run plus the most recently updated others up to 10
  (`DONE_COLUMN_LIMIT`), with "Show all N". A "Needs you" strip lists runs in
  `awaiting-human` or `blocked` (`NEEDS_HUMAN_STATES` in `src/lib/runs.ts`). The runs view lists runs with
  project, state, current step, elapsed time (ticking each second while active) and
  cost. One event stream on `/api/events` (`src/lib/stream.ts`) applies
  `run` and `step` messages to local state (the step label comes only from the
  run's highest step id), refetches projects on `project` messages, a project's
  tasks on `event` messages, the runs list when a run is unknown or a step reports
  cost, and everything on each open (the first load waits for the first open).
  When the browser closes the stream for good (a 401 after a factoryd restart
  mints a new token) a banner says to run `factory open` and a new stream is tried
  after 2 s, doubling to 30 s. `RequestSequence` drops fetch responses older than
  the latest request for the same resource. Task cards sort by task number.
  Fetches use the cookie. `proxy.ts` gives `vite dev` an `/api` proxy to the
  factoryd in `$FACTORY_HOME/factoryd.json`: it rereads the file per request (the
  port is fixed at start; a change is only warned about), adds the bearer token and
  sets Host and Origin to `127.0.0.1:<port>` only when the request's Origin is
  absent or the dev server's own (another Origin gets 403, an unreadable file
  502); without the file at start the proxy is off.
- **Watcher and trigger** (`watcher/`): one `ProjectWatcher` per project runs
  `backlog task list --json --watch` in the main checkout. Each emission is a full
  pretty-printed JSON document (not NDJSON), split by brace depth. The child restarts
  with backoff (500 ms doubling to 30 s); the reason goes to `projects.last_error`.
  `applyTaskList` runs in one store transaction (the store's `transaction()` joins an
  open one): diff against `task_snapshots` into `task.created`, `task.removed`,
  `task.statusChanged`, `task.assigneeChanged` events (keyed by id, so a title rename
  is not a create/remove), snapshot update, then trigger evaluation. A run is queued
  (`createRun`, state `queued`, event `trigger.queued`) when a task has the trigger
  assignee, is in the trigger status, has no open run, all dependencies (from the
  list's `dependencies` field) are in the done status, the main checkout is on base,
  and either the task never had a run, newly entered the trigger state against the
  stored snapshot, or carries a pending hold. Otherwise it records a per-task hold
  (`unmet-dependencies`, `active-without-run`, `main-off-base`) in `task_holds`, and
  `main-off-base` also sets a project warning in `project_warnings`; the base check
  repeats every 5 s. Factory's own edits cannot re-trigger because the run exists
  before any claim edit and later states are not the trigger status; factory must
  never move a task back into the trigger status itself.
- **Project sync** (`packages/daemon/src/projects-sync.ts`): at start and on every
  `config.yml` change factoryd loads each listed project; valid ones go to the
  `WatcherManager` (upserted and enabled), invalid ones are stored disabled with
  their errors in `last_error` (and their `auto-commit` warning cleared). Valid
  projects with Backlog `auto_commit: true` get an `auto-commit` project warning.
  Store rows whose path is no longer in `config.yml` are set disabled. Shutdown
  stops all watchers. A change to a project's own `factory.yml` or Backlog config
  (including `auto_commit`) is picked up only on the next `config.yml` change or
  restart.
- **Dev server** (`devserver/`): `startDevServer({start, url, cwd, env, logPath,
  readyTimeoutMs?, pollIntervalMs?, stopGraceMs?})` allocates a free 127.0.0.1 port
  (bind port 0, read, close), substitutes `{port}` with `substitutePort`, and spawns
  the start command with `shell: true, detached: true` so it leads its own process
  group; stdout and stderr are appended to `logPath`. Ready means `fetch(url)`
  answers with a status below 500 (polled every 250 ms, 2 s per request, 60 s
  default timeout). An exit before readiness rejects at once with
  `DevServerEarlyExitError` (exit code, signal, log path); a timeout rejects with
  `DevServerTimeoutError`; both stop the group first. `stop()` is memoized: SIGTERM
  to the group only while the leader is unreaped, then after a 5 s grace SIGKILL to
  the group if any member remains. There is no retry if the server loses the port
  race after allocation. Not yet used by a verifier (TASK-15).
- **Guard** (`guard/`): not yet wired into the engine (TASK-26 does that).
  `checkBacklogUntouched({worktreePath, baseRef, backlogDir})` (backlogDir relative to
  the worktree, baseRef the run's fork point) collects paths under the backlog folder
  that differ from base (`git diff --name-only <base>` plus untracked files); if any,
  it removes agent-added files, restores the folder to base in index and working tree,
  cleans untracked files there, and when HEAD itself differed makes a revert commit
  (author `factory <factory@localhost>`, `--no-verify`, message
  `factory: revert agent changes under the backlog folder`). Returns `{clean:true}` or
  `{clean:false, paths, reverted, revertCommitCreated}`; ignored files are untouched.
  `buildGuardHook({worktreePath, backlogDir})` returns a PreToolUse matcher for
  `Write|Edit|MultiEdit|NotebookEdit|Bash`: file tools are denied when the realpath'd
  target (nearest existing ancestor for new files) is outside the worktree, inside
  its backlog folder, or unreadable; Bash is denied when a quote-aware split of the
  command finds a simple command `git ... push` (skipping env assignments, common
  prefixes like sudo/env/xargs, git global options, and recursing into `sh -c`).
  Aliases, scripts, eval and expansions are not seen, so the hook is an early warning
  and the post-step check is the real guard. `buildPromptHeader` appends
  `FACTORY_TASK_OWNERSHIP_NOTICE` (factory owns status and notes; do not run writing
  backlog commands or edit the backlog folder) to every step prompt.
- **Engine** (`engine/`): `RunEngine({store, runner, factoryHome, factoryVersion,
  resolveProject, budgets, models})` with `start()`, `stop()` (aborts the running session through
  `SessionRunInput.signal`, leaves that step `interrupted` and the run resumable, and
  starts no further step), `kick()`, `drain()` and
  `processNext()`. One run at a time: a run mid-flight (`claimed`, `worktree`,
  `prepare`, `implement`) is resumed before the oldest `queued` one. Each step writes the run
  state (`run.stateChanged` event) and a `running` step row in one transaction
  before acting, then marks the step `done` or `failed`. Steps: `claim` (task to the
  `active` status, comment `executor: factory <version>` / `run: <id>` /
  `starting: worktree`, author `factory`), `worktree` (`createRunWorktree`, stores
  branch, path and baseSha; skipped if the run already has a path), `prepare`
  (copies each `worktree.copyFiles` entry from the main checkout to the same path in
  the worktree, blocking on a missing entry or one that resolves outside the checkout;
  then runs each `worktree.setup` command in order with `shell`, its own process group
  and the session env allowlist plus `worktree.envAllow`, output with header and
  exit/duration footer in `<home>/runs/<run id>/prepare/NN-setup.log`; a non-zero exit
  or the 15 min per-command timeout blocks the run, naming the command and the log
  path relative to the factory home; event `run.prepareFinished`; a crash mid-setup
  reruns the whole prepare), `implement` (prompt `Implement <id>: <title>` with
  description, acceptance criteria, definition of done and references sections, the
  task-ownership line, commit at checkpoints without pushing, and a request for the
  structured summary `{changed, verified, left}` passed as `outputSchema`; limits from
  project budgets over global ones, `maxBudgetUsd` = perRunUsd minus cost recorded so
  far; `extraEnvAllow` = `worktree.envAllow`; `preToolUseHooks` = the guard hook for
  the worktree and the project's `backlogDir`). After a successful session, inside
  the implement step: `checkBacklogUntouched` against the run's baseSha; reverted
  changes record `run.backlogReverted` and a task comment listing the paths, and the
  run continues; changes that could not be reverted block it. Then the notes get
  `Session <id>:` with `Changed/Verified/Left` lines, or a missing-summary note with
  the result text (a failed notes write is logged). The guard check runs only after
  a successful session, so a blocked run's branch can still carry task-file edits.
  A finished implement sets the task to `review` and the run to `awaiting-human`;
  the engine writes only `active` and `review`, never the ready status. A thrown
  error, a factory or SDK limit, an error result, a spent budget or an unavailable
  project moves the run to `blocked` (`runs.outcome`, `run.blocked` event) and
  comments `blocked: <step>` / `reason: ...` on the task (a failed comment write is
  logged). On pickup, steps left `running` become `interrupted`; an interrupted
  implement is rerun resuming its session id with a note to check `git status`, up to
  3 implement rows, then blocked; a done implement is never rerun (only the hand-off
  is repeated). Gap: a crash inside `createRunWorktree` before the path is saved
  makes the rerun fail on the existing branch and block. Started by factoryd (see below).
  `EngineProject` carries `backlogDir` (from `LoadedProject.backlogDir`: the
  `backlog_directory` setting, otherwise `backlog` or `.backlog` by where the config
  was found).
- **Engine host** (`packages/daemon/src/engine-host.ts`): factoryd startup order is
  instance file, store, global config, `createEngine`, orphan cleanup, project sync,
  HTTP server (a taken port fails startup here, before any run work) and factoryd.json
  rewrite with port and token, `engine.start()` (resumes mid-flight runs, then queued ones), config watcher. The
  engine gets an `SdkSessionRunner`, the global budgets and models read once at start
  (schema defaults if config.yml is invalid; a later config.yml change needs a
  restart), and a `resolveProject` that reloads the project from its main checkout
  on every resolve (so a factory.yml edit applies from the next step) and keeps one
  `BacklogAdapter` per checkout and base branch. The watcher manager's `onApplied`
  kicks the engine whenever a sync queued runs. On shutdown, running steps are marked
  interrupted, then the registry runs `engine.stop()` alongside the other callbacks
  (10 s limit) before the store closes. After a SIGKILL instead, the next start's
  orphan cleanup stops the recorded claude child and the engine turns the `running`
  step into `interrupted` and resumes it; each resume uses one of the 3 implement
  attempts.
- **Live behaviour** (TASK-27, 2026-11-28, scratch repo): factoryd took four tasks
  from Up Next to Pending Review unattended (Haiku and Sonnet), each with commits on
  its run branch and the session summary in the notes. After a SIGKILL mid-implement
  the restart stops a still-live claude child (`orphan check ... terminated`) or logs
  it `gone` if it already exited on its own, and resumes the same session with the
  git status note. The cost of a killed step is not recorded (its `cost_usd` stays
  null), so the run budget undercounts after a kill; interrupted steps keep their
  child pid and are re-checked (logged `gone`) on every start.
