# System architecture

The planned architecture is in
[factory-design.md](../knowledgeBase/designs/factory-design.md) sections 3 to 11.
This file records implemented behavior; keep approved plans in the design doc.

Implemented so far are library modules in `packages/core`, not yet wired into a
running process (no factoryd, watcher, engine or runner yet):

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
