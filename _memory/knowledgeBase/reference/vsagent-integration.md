# vsagent integration facts

Gathered 2026-11-27 by reading vsagent source (`../vsagent`, extension 0.5.0) and
`~/.claude/sessions`. Not yet confirmed by running a factory session; the spike
task confirms them. Paths are relative to the vsagent repo.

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
  (`"entrypoint":"sdk-ts"`, `"kind":"interactive"`). vsagent's note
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
