# System architecture

The planned architecture is in
[factory-design.md](../knowledgeBase/designs/factory-design.md) sections 3 to 11.
This file records implemented behavior; keep approved plans in the design doc.

Implemented so far: library modules in `packages/core` and the `factoryd` process
with its `factory` CLI in `packages/daemon`. The watcher, engine and web app are not
wired in yet, so a running factoryd does no work beyond lifecycle and config.

- **Config** (`config/`): `FACTORY_HOME` (default `~/.factory`) is created with a
  default `config.yml` on first use and never overwritten. Global config fields:
  `projects` (paths), `webPort` (4747), `concurrencyLimit` (1), `models`, `budgets`.
  A project is loaded from its main checkout: `factory.yml` at the root plus the
  Backlog.md config found at `backlog.config.yml`, `backlog/config.yml` or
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
  `structured_output` is validated, with a fenced json block as fallback. Factory's
  own wall-clock limit and a turn limit (SDK limit + 1) abort the query. Metrics come
  from the result message, tokens summed over `modelUsage`. The runner never sets a
  step's state; the engine owns it. A structured-output step uses extra turns for
  the output tool call.
- **factoryd and CLI** (`packages/daemon`): `factory start|stop`, `projects
  add|list|remove`, `worktrees prune [--max-age]`. State is `FACTORY_HOME/state.db`;
  `factoryd.json` {pid, version, startedAt} is written atomically and a second start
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
