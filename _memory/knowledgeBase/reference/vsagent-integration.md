# vsagent integration facts

Gathered 2026-11-27 by reading vsagent source (`../vsagent`, extension 0.5.0) and
`~/.claude/sessions`, then checked on 2026-11-28 by the TASK-2 spike
(`spikes/sdk-visibility/`, Agent SDK 0.3.332, Claude Code 2.1.332, haiku sessions in
a linked worktree of a scratch repo under `~/.factory/spike/`). Paths are relative to
the vsagent repo.

## Observed in the spike

- A worktree SDK session appears in `sessions.list` with `project.rootPath` = the
  worktree, `repoRootPath` = the main repo, `worktreePath`, `gitBranch` and
  `permissionMode` set. Status was `running` (liveness `observed`) while the process
  ran and `done` (liveness `cold`) after exit. A 10-second session was never seen
  running because each `sessions.list` call took 2 to 12 s with about 1,370
  sessions.
- The transcript lives under the worktree's slug
  (`~/.claude/projects/-Users-josh--factory-spike-worktrees-spike-r1/`).
- `~/.claude/sessions/<pid>.json` appeared within about 5 s of start, stayed
  `status: busy` throughout (including during a long Bash call), and was deleted at
  exit. It carries `"kind":"interactive"`, `"entrypoint":"sdk-ts"` (also for
  `claude -p`, so the two cannot be told apart), and a `name` derived from the cwd
  directory name.
- Title: vsagent showed the `ai-title` (for example "SPIKE-1 hello.txt file"); the
  first prompt's `[factory]` prefix never survived.
- Custom title (TASK-32, 2026-11-28): sending `/rename <title>` as the first user
  message of a streaming-input `query()` works. Claude Code answers it locally with
  its own `result` message (cost 0, `num_turns` 0, "Session renamed to: ...") and
  writes `{"type":"custom-title","customTitle":"[factory] TASK-LIVE implement",...}`
  into the session jsonl (seen 4 times per file) plus a `<session-id>/custom-title.json`
  under the project's `~/.claude/projects/` folder; the step prompt then runs as a
  normal turn with a second `result`. Since vsagent ranks the last `custom-title`
  above `ai-title`, factory sessions should list as `[factory] <task> <step>`; the
  vsagent display itself was not observed at the time.
- Live confirmation (TASK-27, 2026-11-28): four factory sessions run by factoryd in
  worktrees of /tmp/factory-scratch showed in vsagent grouped under the scratch repo
  with titles `[factory] TASK-N implement` (user confirmed). Claude Code stores each
  transcript under the worktree's own slug
  (`~/.claude/projects/-private-tmp-factory-scratch-home-worktrees-factory-scratch-TASK-2-r1/`);
  vsagent still groups it under the parent repo because the worktree is a real
  linked worktree.
- Auto memory: Claude Code's `autoMemoryEnabled: false` setting (Agent SDK `Settings`
  type, sdk.d.ts in 0.3.332, passed through `Options.settings`) disables reading and
  writing the auto-memory directory. Live sessions asked to remember a fact answered
  that no memory tool was available and no `memory/` folder appeared. The bundled
  binary also contains `CLAUDE_CODE_DISABLE_AUTO_MEMORY`, which factory does not use.
- `claude -p` in the worktree wrote the same pid file and listed the same way after
  exit; its live `running` state was not observed (the process finished before a
  list call returned).
- RPC framing: `ws://127.0.0.1:<port>/rpc?token=<token>` (token in the query string,
  `packages/extension/src/daemon-client.ts:534`), JSON-RPC 2.0 messages. Node 25's
  global `WebSocket` works.

## How sessions appear

- vsagent scans `~/.claude/projects/<slug>/*.jsonl` and takes each session's cwd
  from the transcript records (`packages/transcript/src/store.ts`). Any Claude Code
  entrypoint (interactive, `-p`, Agent SDK) produces a transcript, so factory's
  sessions appear with no extra work.
- Project = exact cwd (`packages/daemon/src/sessions.ts:333-337`). A subdirectory
  of a repo is a separate project.
- Worktrees group under the parent repo when they are real git linked worktrees
  (`.git` file with `gitdir: <repo>/.git/worktrees/<name>`), anywhere on disk
  (`packages/daemon/src/worktree.ts:220-258`). Plain clones and copies do not.
- Title precedence: last `custom-title` line, then `ai-title`, then `summary`, then
  first user prompt (`packages/transcript/src/store.ts:459-464`). vsagent cannot
  rename Claude sessions over RPC.

## Live status

- From `~/.claude/sessions/<pid>.json` (busy/waiting/idle, validated against the
  process start time), job state files, and the transcript tail
  (`packages/daemon/src/observer.ts`).
- On Claude Code 2.1.332 SDK-spawned sessions write the pid file
  (`"entrypoint":"sdk-ts"`, `"kind":"interactive"`; confirmed by the spike). vsagent's note
  `_memory/knowledgeBase/reference/cli-sdk-session-visibility.md` says otherwise;
  it was written against 2.1.227 and is out of date.
- SDK sessions are hidden from Claude Code's own `/resume` picker but show in
  vsagent and resume by id.

## Driver conflicts

- vsagent's one-live-driver rule (`packages/daemon/src/server.ts:4025-4042`)
  refuses `sessions.resume` only while the external process reports `running`, or
  when its kind is not `interactive`. An idle but open factory `query()` can be
  resumed from vsagent, giving two drivers on one transcript. Factory therefore
  closes each query at the end of its step.

## Daemon JSON-RPC (future runner option)

- Loopback WebSocket at `/rpc` with a bearer token from `~/.vsagent/daemon.json`
  (mode 0600; token rotates on every daemon restart).
- Methods of interest (`packages/protocol/src/rpc.ts`): `sessions.create {cwd,
  provider?, worktree?, model?, permissionMode?, ...}`, `sessions.send`,
  `sessions.subscribe` (then `chat.*` notifications), `sessions.interrupt`,
  `permissions.respond`, `sessions.list`, `jobs.spawn {..., deliverOnExit}`,
  `jobs.adopt`. Events `session.updated`, `session.removed`.
- Caveats: the extension normally spawns the daemon; it exits after 45 minutes
  with no clients and no work; profile secrets must be passed on every resume; the
  RPC is internal (changes are meant to be additive, with design approval).
