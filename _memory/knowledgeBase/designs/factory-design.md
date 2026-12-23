# Factory design (proof of concept)

Status: approved direction (2026-11-27 planning session); details below are the
initial design and will be revised as tasks are implemented. Sections marked
"Open" are unresolved.

## 1. Purpose and success measures

Factory is a long-running local process that turns Backlog.md tasks into reviewed,
verified branches. It watches several project directories, starts a workflow when a
task is handed to it, drives Claude Code sessions through implementation, review,
fix and verification steps, and presents the result in a local web app where the
user approves or sends back the work.

The proof of concept runs on the user's machine with Claude Code's default CLI
authentication. Later it may move to GitHub or a remote host, so the parts that
touch the machine (session runner, git, verification) sit behind interfaces.

Factory is measured on its own output. Every step records wall-clock time, turns,
tokens and cost, stamped with the factory build that ran it, so changes to prompts,
models or workflow shape can be compared across runs (section 10).

Non-goals for the proof of concept: multi-user access, remote hosting, GitHub PR
integration, Codex sessions, automatic task creation. Planning a handed-over task
is in scope since decision-1 (2026-12-03): every run starts with a plan step whose
plan the operator approves before implementation (section 6, plan).

## 2. Terms

- **Project**: a git repository with a Backlog.md folder (`backlog/` or `.backlog/`)
  and a factory config. Identified by its main checkout path.
- **Task**: a Backlog.md task, identified by its ID (`TASK-12`). File paths are not
  stable: Backlog.md 1.56+ renames the file when the title changes.
- **Run**: one attempt by factory to deliver a task. A task can have several runs;
  a send-back continues the same run.
- **Step**: one unit of work in a run (implement, verify, review, fix, evidence,
  merge). Each agent step is one Claude Code session turn sequence.
- **Review**: factory's lightweight pull-request record for a run: branch, base,
  diff, review findings, evidence, decision history.
- **Evidence bundle**: the verification results and artifacts for a run, and the
  material the human reviews it from (section 8).
- **Session**: one provider session (Claude Code or Codex) with its native
  transcript.

Factory is multi-project: one factoryd serves every configured project, and
every record is scoped to its project. Task IDs repeat across projects
(Studio and vsagent both have a `TASK-12`), so a task's identity is project plus
task ID everywhere: in the store, in URLs, in CLI arguments and in what the web
app shows. Relationships: a project has many tasks; a task has many runs (a new
run after an abort or a reopen; a send-back continues the same run); a run has
many steps; a session belongs to one run and can span several steps, because fix
steps resume the implement session. Review and verify steps each get their own
session. The task is the unit the web app presents; runs and sessions are listed
under it (section 9).

## 3. Components

```mermaid
flowchart LR
  subgraph projects["Projects (any number)"]
    PA["project A backlog/"]
    PB["project B .backlog/"]
  end
  subgraph factoryd["factoryd (Node)"]
    W["watcher (backlog --watch, one per project)"] --> T[trigger] --> E[engine]
    E --> R[session runner]
    E --> G[git / worktrees]
    E --> V[verify step]
    E --> EV[evidence writer]
    E --> BW[backlog writer]
    E --> S[("store (SQLite)")]
    S --> H["HTTP API + SSE"]
  end
  PA --> W
  PB --> W
  BW --> PA
  BW --> PB
  R --> P["Claude Agent SDK / Codex CLI"]
  P --> TR["native transcripts (visible in vsagent)"]
  H --> UI["web app (browser)"]
```

Factory home: `~/.factory` (`FACTORY_HOME` override) holds config, `state.db`,
`runs/`, `worktrees/` and logs.

- **factoryd**: the single long-running process. Started in the foreground with
  `factory start` for the proof of concept; a launchd agent can come later. Writes
  `~/.factory/factoryd.json` ({pid, version, startedAt}; the HTTP API task adds port) and refuses to start if a live
  instance holds it.
- **Watcher**: one `backlog task list --json --watch` child per project, run in the
  project's main checkout. Each emission is a full task list; the watcher diffs it
  against the last snapshot stored for that project and emits `task.created`,
  `task.removed`, `task.statusChanged`, `task.assigneeChanged` events. On startup it
  diffs against the stored snapshot, so changes made while factoryd was down are seen.
- **Trigger**: evaluates events against the project's trigger rule (section 5).
- **Engine**: the workflow state machine (section 6). Persists every transition to
  the store before acting, so a restart resumes at the last unfinished step.
- **Session runner**: wraps the Agent SDK (section 7).
- **Backlog writer**: the only code path that changes task files (section 5).
- **Store**: SQLite through `node:sqlite`. Projects, task snapshots, runs, steps,
  sessions, reviews, events and metrics.
- **HTTP API and web app**: served by factoryd on 127.0.0.1 (section 9).

## 4. Configuration

Two levels:

- **Global** `~/.factory/config.yml`: list of project paths, web port, global
  concurrency limit, default models per role, default budgets.
- **Per project** `factory.yml` at the project root, committed with the project,
  because verification and workflow vary per project:

```yaml
statusMap:            # factory role -> this project's status name
  ready: "Next Up"
  active: "In Progress"
  review: "Pending Review"
  done: "Done"
trigger:
  assignee: "@factory"
  status: ready
baseBranch: main
models: { implement: sonnet, review: opus }   # verify: model for the verify step, default the implement model
# plan: model for the plan step (built, TASK-71.1), default the implement model
# a fix step runs on the implement model (models.fix was removed, TASK-13)
runners: { review: codex }       # planned, not in the schema yet (ignored if set); default claude; see section 7
# the built fields and defaults are documented in docs/configuration.md (TASK-98.3)
budgets: { perRunUsd: 10, perStepTurns: 80, perStepMinutes: 45 }
review: { maxFixRounds: 2 }
worktree:
  copyFiles: [".env"]            # copied from the main checkout
  setup: ["python -m venv .venv", ".venv/bin/pip install -r requirements.txt"]
  envAllow: ["HF_TOKEN"]         # variables passed through to sessions and commands
verify:
  tests: "python -m pytest -q"   # rerun by the verify agent as a backstop hard check
  app:                           # how to run the app; how to exercise it is the repo's own guidance
    start: "./dev-webui.sh --port {port}"
    url: "http://127.0.0.1:{port}"
    instructions: "Use the verify-studio skill."
  liveCheckUsd: 2                # approved spend per verify session on live checks outside it, default 2
steps:                           # per-step settings; MCP servers are found by name, see section 7
  implement: { mcp: { allow: [], deny: [] } }
  verify: { mcp: { allow: [chrome-devtools] } }
```

`verify.app.start` is optional: without it factory starts nothing and gives the agent
`url` as is. An old `verify` written as a list of steps is rejected with a message that
says so. In `steps.<role>.mcp`, `allow: ["*"]` means every discovered server and `deny`
removes names from that; with no setting a step gets no MCP server besides factory's own.

`verify.liveCheckUsd` is money the operator approves in advance for live checks that spend
outside the verify session, such as agent runs in a scratch copy of the app. The amount
applies to each verify session, fix rounds included. The plan and verify prompts state it:
the planner gives each such check's expected cost and does not make checks depend on cost
approval, and the verify agent estimates costs, keeps a running total, runs the checks and
counts a check skipped for cost within the amount as a fail. Before going past the amount
it calls `ask_operator`. The run budget (`budgets.perRunUsd`) does not count this spend,
since it happens in other processes.

`{port}` is a free port allocated per run, so a run's dev server does not collide
with the user's own server or another run.

The config is validated with zod at load and on change; an invalid project config
disables that project and is reported in the web app. Status names are mapped per
project because projects differ (vsagent uses "Up Next", Studio uses "Next Up").

## 5. Backlog integration

- **Reading**: the watcher's `--json --watch` stream for change detection;
  `backlog task view <id> --json` for full task content when a run starts.
- **Writing**: factory is the only writer of status, assignee, comments, notes,
  the implementation plan and acceptance criteria checks for tasks it runs, and always writes against the main checkout
  (`BACKLOG_CWD=<main checkout>`). An uncommitted task edit inside a worktree is
  invisible to the main checkout and to the watcher, so agents never edit task
  files. Project CLAUDE.md files often tell agents to update tasks through the CLI,
  so the guard has three parts: the step prompt says factory owns task status and
  notes; a PreToolUse hook denies Write/Edit outside the worktree or under its
  backlog folder, and `git push`, as an early warning; and the real check runs after
  every step: the run branch's diff against base under the backlog folder must be
  empty, otherwise factory reverts that path and flags the run. "Base" here is the
  newest commit of the target branch the run branch contains (the merge base), so
  backlog changes that arrive by merging the target branch, by the agent or the sync
  step, are not agent edits. When the verify step's revert adds a commit although
  verify changed nothing, the round's verify baseline moves to the new HEAD so later
  attempts and the review step do not count factory's own commit as a change.
- **Main-checkout mutex**: all git and backlog CLI operations against a project's
  main checkout go through one per-project mutex, so factory's own task edits,
  auto_commit commits and merges never race each other.
- **Locking**: Backlog.md takes a per-task lock and fails a colliding edit at once
  ("being modified by another process"). `task edit` has no JSON output and every
  failure exits 1, so the collision is recognised by that documented text; the
  writer retries with backoff and records each failure.
- **Trigger rule**: a run is queued when a task has the trigger assignee and is in
  the `ready` status with no open run. The rule is evaluated on every change event
  and against current state at startup and when a project is added. The explicit
  assignee keeps tasks the user did not hand over out of factory's reach.
  - A task whose Backlog `dependencies` are not all done waits; the board says why.
  - Changes factory made itself are recognised and do not re-trigger.
  - A task in the `active` status assigned to the trigger assignee with no factory
    run is not picked up; the board shows a warning.
  - An open run is any run not merged or aborted. After a run is aborted (or a
    blocked run is aborted from the web app), a new run starts only when the task
    newly enters `ready` with the trigger assignee. Abort of a blocked run and Retry (abort plus a
    fresh queued run for the same task, task status untouched) are built (TASK-58); the abort is a
    `decisions` row of kind `abort`. Abort of a run with a live session, a queued run or one waiting for review is built (TASK-31): the run's abort signal stops the session, then the run moves to `aborted`. Resume of a
    blocked run (same run, same worktree and branch, from the blocking step, with optional higher limits) is
    built (TASK-59): see the Resume paragraph of the system architecture note.
  - Built (TASK-71.2, decision-1): while a run waits for plan approval the task stays in
    `ready`. Moving it to `active` by hand at that point counts as approving the
    plan (actor `backlog`), an exception to flow 5 in section 6. The watcher finds
    such runs on every evaluation (`planApprovals`), and the engine checks the task's
    status itself when it parks a run, so a move made before the park counts too.
- **Provenance**: on claim factory sets status `active` and adds a comment in the
  vsagent format (`executor: factory <version>`, `run: <run-id>`, `starting: ...`).
  Step results are appended to Implementation Notes prefixed `[<session-id>]`.
- **auto_commit** (decision 2026-11-28: allowed, with a warning): with
  `auto_commit: true` each CLI edit makes a commit on whatever branch the main
  checkout has checked out. Factory shows this on the project's status and does not
  change project config.
- **Main checkout on base**: factory never checks out a branch in the main checkout
  (all its work happens in worktrees), so the main checkout leaves base only when the
  user or another agent switches it. While it is off base, factory starts no new
  runs for that project and holds its backlog writes in the store, flushing them in
  order once the checkout is back on base; the board shows a prominent warning with
  the branch name. Runs already in progress continue in their worktrees.

## 6. Workflow

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> worktree
  worktree --> prepare
  prepare --> plan
  plan --> awaiting_plan_approval
  awaiting_plan_approval --> claimed: approve plan
  claimed --> implement
  implement --> sync
  sync --> verify
  verify --> review
  review --> fix: blocking, rounds left
  fix --> sync
  review --> evidence: clean, or rounds exhausted
  evidence --> awaiting_human
  awaiting_human --> merge: approve
  awaiting_human --> fix: send back (comment)
  merge --> done
  done --> [*]
  note right of awaiting_human
    Also entered when any agent step asks the operator a question;
    the reply resumes that step's session.
  end note
  note left of verify
    Any step: error, budget exceeded or abort leads to blocked
    (task gets a comment; run visible in the web app).
  end note
```

The plan step is built (TASK-71.1): a run goes queued, worktree, prepare, plan, then parks in
`awaiting-plan`. Plan approval is built (TASK-71.2, decision-1, 2026-12-03): `RunEngine.approvePlan` moves
the run to `claimed`, and the engine then claims, merges base into the run branch (the `base-sync` step) and
implements. Runs claimed before the plan step existed continue without a plan or a base-sync.

- **claimed**: task set to `active` (skipped when the task is already there, as after a
  hand move), provenance comment added with `starting: implement`. Claim runs after plan
  approval (TASK-71.1, TASK-71.2), so the task stays in `ready` while factory plans and waits.
  Claim also writes the approved plan into the Implementation Plan field (see section 7).
  After claim a `base-sync` step merges the base branch into the run branch, so a plan
  approved days later is implemented on the current base; a conflict there blocks the run.
- **worktree**: `git worktree add` of a new branch `factory/<task-id>-r<run>` from
  the base branch, under `~/.factory/worktrees/<project-slug>/<task-id>-r<run>`.
  A real linked worktree is required for vsagent to group the sessions under the
  project; placing it outside the repo avoids touching the project's `.gitignore`.
  `factory worktrees prune` removes worktrees and branches of aborted or blocked
  runs past a configured age.
- **prepare**: a fresh worktree has no installed dependencies or untracked config.
  Factory copies the configured files from the main checkout and runs the setup
  commands in the worktree; a failing setup blocks the run.
- **plan** (built, TASK-71.1): an agent session in the run worktree, on
  `models.plan` (default the implement model). It reads the task, its Implementation
  Plan field (factory's earlier run sections labelled as previous runs) and the repo,
  and decides whether the existing plan is enough for this run. Either way it returns
  the plan for this run: the implementation plan, the verification plan (section 8.1)
  and a structured list of context the implementer must load first (`path`, `why`:
  source, tests, memory docs, design sections). When it judges the existing plan
  sufficient it says so and why. It can ask the operator a question like implement.
  Factory checks that each context path exists in the worktree and lists missing ones
  on the approval page. Context paths should be relative to the worktree and inside it, or absolute inside a run evidence
  folder (`<home>/runs/<id>/evidence`; implement and verify can read those, since they run with
  bypassPermissions and a guard that blocks only writes). A path that is neither no longer fails the plan (TASK-104):
  factory drops it from the context, stores it as `rejectedContext` with a reason and shows it on the
  approval page. An empty list needs the agent's reason (the schema rejects anything else). The session has read-only tools (Read, Grep,
  Glob). A path that resolves outside the worktree through a symlink is reported as missing. The stored
  output is the plan step's row output with a `missingContext` list. When the step ends factory comments
  `plan: waiting for approval` with the run id on the task.
- **awaiting plan approval** (built, TASK-71.1 and TASK-71.2, decision-1; run state `awaiting-plan`, parked like
  `awaiting-human`): the run waits for the operator,
  who reads the plan on the task page as evidence (built, TASK-71.3: plan, verdict, context list with
  missing paths flagged, and a notice when the task changed after the plan was made, found by comparing a
  digest of the task fields saved with the plan against the task now) and approves it from the web app or
  `factory approve`, or moves the task to `active` by hand (section 5), or aborts it
  (the task stays in `ready`). Like any waiting run it frees the engine's
  one-at-a-time slot. Missing context paths are reported but never refuse approval,
  since a hand move cannot be refused. A task moved to done while its run waits
  closes the run. Approval always comes from
  the operator, even when the agent found the existing plan sufficient. On approval
  factory writes the plan into the task's Implementation Plan field in its own marked
  section and runs claim, then syncs the run branch with base before implement,
  because the worktree was cut at plan time. Send back with a comment is built (TASK-31): the plan step reruns
  with the comment and the previous version, and the run parks in `awaiting-plan` again. A plan revision is not a
  round and does not count against `review.maxFixRounds`; each version is a plan step row, the task page tells them apart
  (version number, the comment that asked for it, earlier versions) and the latest version is the one approved. The
  choices at the wait are approve, send back or abort. The comment box in the web app is TASK-20.
  Acceptance criteria (TASK-115): the plan session stays read-only but may return `criteriaChanges`
  (`remove` and `amend` name an existing criterion by number and exact text, `amend` also gives `newText`; `add` lists new
  single-line criteria) when the task has none or they are vague, untestable, duplicated or contradict the description.
  Factory checks removals and amendments against the task's criteria (read from the main checkout) when the step ends:
  the ones that match are stored as `criteriaChanges`, the others as `criteriaRejected` with a reason, and the web app shows
  both in "Acceptance criteria changes". The task is not touched until approval. The claim step then re-reads the task
  from the main checkout, so operator edits made since the plan are kept, and applies the changes
  (`BacklogAdapter.editCriteria`: one `backlog task edit` that replaces the whole list in the original order, amended items in
  place and additions last; Backlog keeps the checks of items whose text is unchanged), then commits that task file, and only
  that file, on the main checkout's base branch. The commit makes the new criteria the task's definition everywhere: later
  steps read the task from the main checkout, and the run branch gets the file with its base sync before implement. A change
  that no longer fits at approval is left out and the task gets a comment. The edit re-reads the task inside each attempt and the
  commit step also runs when the edit has nothing left to change, so a replay after a crash or a held write adds no duplicate,
  changes nothing that changed meanwhile and finishes the commit. A failed write of the criteria or of the plan text, and a criteria write held because the main checkout is off its base
  branch, blocks the run at claim (the operator asked for this in review), since implement, verify and review need both; resuming the run writes them again. A held edit whose
  task cannot be read is dropped on replay, as for the plan text. A criterion is matched by number and text, so with two
  criteria of the same text a replayed removal can match the second. A send back or an abort leaves the task as it was. Definition of Done items are not changed by the plan step; the adapter can edit them since TASK-122.8 (`editDefinitionOfDone`, remove and add only, see run-statements.md).
- **sync**: implemented in TASK-30 (2026-12-03). Before each verify (after implement and after each
  fix) the engine merges the current base branch into the run branch in the run worktree with a
  merge commit (`git merge --no-ff`; no rebase, so the agent's commits stay as they are). When base
  has nothing new it changes nothing. When the merge brought changes it reruns the project's setup
  commands (logs under the run's `prepare/sync-round-N/`). The sync is a recorded step (role and run
  state `sync`) in the run's current round, with a `SyncOutput` (`unchanged`, `merged` or `conflict`,
  the base tips, the files) on the step row. The run's `baseSha` moves to the base tip each sync
  merges, so the verify and review diffs, the evidence capture, the backlog-edit check and the web
  app's run diff show only the run's own changes; the fork point stays in the first sync's output
  (`from`). A restart makes no second merge commit (the branch already has the tip) and does not
  repeat a finished sync; an attempt that died after the merge repairs `baseSha` and reruns setup.
  A conflict leaves the markers in the worktree and starts a fix round with the fix source `conflict`
  (`startRound(runId, "fix", {source: "conflict", own: [<factory note>]})`, TASK-122.4); the note's text lists the conflicted files and
  tells the agent to resolve them and commit the merge. The round then runs fix, sync, verify, review
  and evidence. Conflict rounds do not count against `review.maxFixRounds` (only sources `review`
  and `verify` count) and run even when it is 0. The sync after such a fix blocks the run, with the files in the
  reason, when a merge is still in progress, paths are unmerged, the base tip is not in HEAD (the merge
  was aborted or not committed) or conflict markers remain in the conflicted files. Not covered: a
  base that moves again during a conflict fix gets a new sync, which can start another conflict round.
  The operator can start the same kind of conflict round from a run whose merge was refused for a conflict (see merge, "Resolve merge conflicts").
- **implement**: a session with the task's description, acceptance criteria,
  definition of done and references, plus the project's own CLAUDE.md/AGENTS.md
  (loaded through the project setting source). The agent writes a verification
  plan before coding (section 8.1), runs the project's checks as it works and
  saves their output to the run's evidence folder, commits at checkpoints and
  ends with a structured summary (what changed, what was verified, what is left,
  the plan).
  Built (TASK-71.4, decision-1): implement starts a fresh session (it does not resume
  the plan session) whose prompt carries the approved plan, with its context list first;
  it no longer writes its own verification plan, and factory checks the context paths
  again before the session starts, marking missing ones in the prompt and the task notes.
  Until verify and review exist (m1), a finished implement step moves the task to
  `review`; afterwards the evidence step owns that transition.
- **verify**: an agent session that reads the task's requirements and the repo,
  then exercises the change to produce the evidence for it: that the task's
  requirements are met, that nothing else broke and the repo's working
  agreements were followed. Factory itself runs the project's test command (`verify.tests`) before the session starts, and the agent works from that result,
  works through the verification plan, and packages the result in the evidence
  format factory presents (section 8.3). It can ask the operator a question like
  implement, and the reply resumes it. A failing test run (non-zero exit code, with an
  unchanged log, listed failures and no other problem) that has a failure not shown to fail on the base commit (see below) starts a fix round with source `verify` instead of
  blocking (TASK-85; user, 2026-12-10, replacing the 2026-12-01 decision that blocked the run
  on it): the review and evidence steps of that round do not run, and the round counts against
  `review.maxFixRounds` together with review rounds. When no automatic rounds remain, or the cap
  is 0, the run blocks with a reason saying the tests still fail after N fix rounds. The other
  verify blocks stay blocks and start no round: a changed worktree, a dev server that did not
  start, no documented way to drive the app, no valid report, a test command that times out, cannot start or leaves an unusable log, a factory test log that verify changed, and failing
  tests that are not listed or not in the log (the evidence step does not run and the run
  shows the block reason, user, 2026-12-01). A failing rerun that also has one of those
  problems blocks with all the reasons. A bare claim that tests pass is never
  taken as verification; the implementer's saved test output and the verify
  agent's rerun are.
- **review**: a separate session on a different model reads the diff against base,
  the task, the verification plan, the verify output and the project's
  CLAUDE.md/AGENTS.md. It returns a markdown review, calling out changes the
  task did not ask for (section 8.2), and one flag saying whether anything in it
  blocks merging; the flag was all the fix loop needed (decision 2026-11-28), until TASK-122.4 replaced it with `next` on each problem and an open-red-problem rule (`run-statements.md`, build step 3). The
  reviewer
  cannot edit files: its session is restricted with the SDK `tools` option to
  read-only tools and the diff is passed in the prompt.
  Implemented in TASK-12 (2026-12-02): the tools are Read, Grep and Glob, the session has no
  MCP servers (so no `ask_operator`; the review cannot stop to ask), and factory compares the
  worktree before and after like verify and blocks the run on a change. The result is
  `{review, blocking, summary}` (now `{problems, decisions, threadVerdicts, review, summary}`, with `blocking` computed): the extra short `summary` goes to the task notes with the flag
  and the full markdown stays on the step row for the run page. Config that sets
  `models.review` equal to `models.implement` (trimmed, case-insensitive; aliases such as
  `opus` against a full model id are not resolved) is rejected at load, and the engine checks
  again before the session. The fix step (TASK-13) acts on the open problems addressed to fix; a reviewer in a later round gets the run's open
  problems and choices by id and answers each with a verdict by id (build step 2 of `run-statements.md`);
  the previous round's review markdown is no longer passed on.
- **fix**: resumes the implement session (`resume: <session-id>`; the latest fix session in
  later rounds) with a list of statements (the open problems addressed to fix, each in full) and the sender's comment, plus the rest of the run's open problems
  and choices by id and the operator's statements (build steps 2 and 3 of `run-statements.md`). Implemented
  in TASK-13 (2026-12-03). It runs on the implement model (`models.fix` was removed; an old
  config that still has it loads and the key is ignored), has the `fix` run state and step role,
  can ask the operator like implement does (the reply resumes the fix session), is interrupted and
  resumed within `MAX_STEP_ATTEMPTS`, and counts against `perRunUsd` and the per-step limits; a
  spent budget blocks the run before the fix with the usual reason. The step takes the text it
  acts on and its source (`review`, `verify`, `human` or `conflict`) as inputs: statement refs and a comment, stored in the round-start event
  (`RunEngine.startRound(runId, "fix", {source, statementIds?, own?, comment?})`; events stored earlier keep `{text, source}` and still read), so the human send-back (`RunEngine.sendBack`, TASK-31, source `human`) feeds
  it a comment without changing the step. After a review with an open red problem addressed to fix (`next: fix`) the engine starts a fix round
  while the run's automatic rounds (round starts with source `review` or `verify`, counted from the stored
  events so a restart does not reset the count) are fewer than `review.maxFixRounds`; `0` means no
  fix step. Human send-backs are not capped and do not use up automatic rounds. A failing verify test rerun
  starts a fix round the same way (source `verify`, TASK-85; user, 2026-12-10) and shares the same count: the fix text has
  the command, exit code, the failures that are not already failing on base (from the base-tests comparison) and
  the output excerpt the verify agent reported (`testRun.excerpt`, optional; factory does not parse runner output) or the
  tail of the saved log when none came, and the path of the full log. A rerun whose failures all already fail on base
  starts no round. The task notes head the round "Fix round N (failed verify)" and the
  run page shows the fix step as "fix (failed verify)". A round that
  starts from fix runs fix, sync, verify, review and evidence; the fix agent is told to address each
  listed statement, commit, give one verdict per statement (addressed, or declined with a reason) and a summary that factory appends to the task notes as "Fix
  round N". When rounds run out the run still goes to evidence: evidence.md and the task notes say
  the review still blocks after N automatic fix rounds and carry the final review (a "turned off"
  line when `maxFixRounds` is 0). A fix round can also start from a sync conflict (source `conflict`, TASK-30; see sync).
- **Rounds** (TASK-62): a run can repeat steps. Each step row carries the run's round (the
  run has a current round, starting at 1; migration 5). The fix loop, a sync conflict and a human send-back and a failing verify test rerun each start a new round through one engine entry point,
  `RunEngine.startRound(runId, fromRole)`, which raises the round and reruns that role and every
  role after it (`fix`, which also takes the text to act on, or `verify`). Claim, worktree
  and prepare run only in round 1. Finished-step checks, the latest verify and review output, the
  verify worktree baseline, the evidence-notes guard and the attempt limit are per round; run cost
  and the budget stay per run. A restart resumes the run's current round. Round 1 writes
  evidence directly in the run's evidence folder, as before; round N later than 1 writes in
  `evidence/round-N/` (its own `evidence.md`, `factory/` capture and agent files), and earlier
  rounds' files stay. Stored evidence results keep paths relative to the evidence root
  (`round-2/check.log`). The evidence folder's own `evidence.md` (the file the web app renders)
  is the final round's bundle (TASK-13): final round's verify results and review, paths relative
  to the evidence folder, and an "Earlier rounds" section linking each earlier round's folder. A
  round 1 `evidence.md` (it exists only when round 1 reached the evidence step) is kept as
  `round-1-evidence.md` and linked. The round's own folder also keeps its `evidence.md`. Choosing
  a round to show in the web app is left to TASK-29.
- **evidence**: assembles the bundle, appends its summary to the task notes, sets
  the task to `review` (Pending Review).
  When a later fix round begins (send-back or merge conflict), a task still in `review` is moved
  back to `active` (In Progress); any other status is left alone.
- **merge**: on Approve (web button or `factory approve`; TASK-64), the run moves to `merging`
  and the engine merges the branch into base with a merge commit (`--no-ff`), built in a
  temporary worktree of base (decision 2026-11-28). If base moved since the run branch was
  created (the branch's merge base is not the base tip), factory copies the configured files,
  runs the setup commands and `verify.tests` on the merged result in that temporary worktree,
  saves the logs under the run's `evidence/merge/`, and advances base only when they pass
  (decision 2026-12-03). A branch whose last sync merged the current base tip (TASK-30) has its
  merge base equal to the tip, so no merge-time tests run for it; there is no verify and review rerun
  at approve (decision 2026-12-03). The main checkout is fast-forwarded with git's own check (`git merge
  --ff-only`): unrelated uncommitted edits do not block it, because the main checkout always
  carries uncommitted backlog edits when `auto_commit` is false; edits to a file the merge
  changes, or a main checkout that is not on base, leave base unchanged (decision 2026-12-03).
  A refusal (conflict, failing tests, off base, local changes) returns the run to
  `awaiting-human` with the reason, and approving again re-merges against the current base
  tip. A refusal for a conflict also offers **Resolve merge conflicts** (TASK-136; web task page next
  to Send back, board card next to Approve, `POST /api/runs/:id/resolve-conflicts` with an optional
  `{text, actor}`, `factory resolve-conflicts <run-id> [comment...]`). The refusal itself starts nothing:
  the run waits in `awaiting-human` until the operator picks an action. The action
  (`RunEngine.resolveMergeConflicts`) needs an awaiting-human run with no open question whose newest step is
  a merge step refused for `conflict`. It merges the current tip of the run's target (base or feature
  branch) into the run branch in the run worktree, which `mergeRun` never does because it builds its
  merge in a temporary worktree, so the worktree gets the conflict markers the refusal named. It then
  moves `base_sha` to that tip and starts one fix round with source `conflict`, whose prompt lists the
  conflicted files and shows the operator's optional comment as guidance (stored as an operator `note`
  statement). The round is recorded as started by the operator (`run.conflictResolveRequested` with the
  actor `web` or `cli`, the files and the comment), does not count against `review.maxFixRounds`, and
  goes through sync, verify, review and evidence like any conflict round; approving again merges against
  the then-current tip. If the fresh merge is clean (base moved again and the conflict is gone) the merge is
  kept and a verify round starts instead, since there is nothing to fix and approving would skip the
  merge-time tests. A merge left in progress by an earlier crashed attempt is reused. Concurrent calls
  for one run get `busy`. The action adds no `decisions` row (the actor is in the event, the task comment
  and the note). Rejected alternative: start a sync-only round first and let its conflict start the fix
  round; that adds a round with no work in it and gives the operator comment no clean place to go. Factory
  never switches the main checkout's branch, and it treats the main checkout
  being on any branch other than base as a project warning, because task edits (and
  auto_commit commits) land on whatever branch is checked out. After merging it ticks the
  criteria and DoD items the evidence shows as passed, writes a final summary from stored
  data, sets the task `done`, commits the task file alone as `Close TASK-N` (decision
  2026-12-03), removes the worktree and branch and marks the run `done`. Progress events make
  a restart mid-merge finish without a second merge or close commit.
- **Feature branches** (subtask half built in TASK-72.1, the parent's own run built in TASK-72.2; decision-2, user, 2026-12-05; TASK-72). As built: the merge for a feature target is recorded with `targetBranch` on the merge output and `runs.target_branch`, the refusal reason is `target-checked-out`, and the diff of a merged run starts from the stored `baseSha`, so it needs neither branch. The opt-out label is read from the parent task. Design: a task's target
  branch is `feature/<parent-id>` when it has a parent without the opt-out label
  (`featureBranch.optOutLabel` in `factory.yml`, default `no-feature-branch`), otherwise base.
  A parent's own target follows the same rule from its parent, so a nested feature merges
  into the feature above it. The worktree step resolves the target, stores it on the run and
  creates the feature branch from base if it does not exist. A subtask run branches from,
  syncs with, diffs against and merges into its target. Approve builds the merge in a
  temporary worktree and moves the feature branch with a compare-and-set ref update
  (rebuilding if it moved); it refuses when the feature branch is checked out in any
  worktree. Task files are still written and committed on base in the main checkout, so a
  subtask shows Done while its code is only on the feature branch. The feature branch takes
  in base only during the parent's run: a parent handed to factory waits until every subtask
  is Done or archived, then its run (no implement or plan step) branches from the feature
  tip, syncs its own target into the run branch, verifies and reviews the combined diff, and
  waits for Approve, which merges into the target, closes the parent and deletes the feature
  branch when its tip is in the merge. A conflict or blocking review in that run starts a fix
  round whose fix session starts fresh, since there is no implement session to resume.
  As built in TASK-72.2: the wait is the hold kind `subtasks-open`, the run is marked by `runs.feature_branch`, a feature branch that does not exist makes the run start from the target tip, a kept feature branch is reported in the merged task comment, and `findMergeCommit` returns the target tip for a deleted branch.
  A parent whose subtasks are all archived still gets a feature merge run when `feature/<id>` exists (the engine checks the branch as well as the subtask list); the final summary lists only subtasks still listed.
  Membership comes from the Backlog parent link only; the plan step does not choose a branch.
  Queueing the subtasks (TASK-140, operator-approved 2026-12-22): when a parent newly enters ready with `@factory`, factory assigns `@factory` and sets the ready status on each eligible direct and nested subtask (`subtasksToQueue` in `watcher/trigger.ts`; writes in `daemon/src/subtask-cascade.ts`), so each queues through the normal trigger and dependencies, concurrency and priority order apply as before. Eligible: not Done, not archived, no opt-out label (and not under an opted-out subtask), not in the active or review status, and unassigned or assigned only to `@factory`. A subtask assigned to someone else or in flight is left alone (an active or review subtask assigned only to `@factory` is factory running its own queued subtask, so it is not listed) and the `subtasks-open` hold message names it. It happens once per entry into ready (the stored snapshot decides "entered", so repeat emissions and restarts do nothing; a parent moved out and back in cascades again), so a subtask the operator unassigns, or one added later, stays unqueued. It is on for every project; a parent with the opt-out label cascades nothing. The `subtasks-open` hold message also names every direct and nested subtask the cascade leaves alone, with the reason, and it is derived from current state on each evaluation. The cascade write is one adapter op (`queue-subtask`) that re-reads the subtask inside the write, also when a held write is replayed after main is back on base, and skips it if it now has another assignee or is Done, active or in review . A failed write is logged and not retried. Rejected: an implicit trigger without writes (subtasks would show no assignee or status); direct subtasks only (a nested parent would have to be queued by hand); overwriting another assignee; repeating on every evaluation (it would undo a deliberate unassign); a `factory.yml` switch (the opt-out label already covers it).
- **Operator questions**: any agent step can stop and ask the operator a
  question or raise an issue (user requirement, 2026-11-28), through a small
  factory-provided MCP tool (`ask_operator`) that records the question and tells
  the agent to end its turn. The step ends in state `asked` and the run waits in
  `awaiting-human`; the task stays in its active status. Several questions in one
  turn get one reply. The question is on the run's API response and in a task
  comment; the task page shows the question in a callout with a reply box. The reply goes
  to `POST /api/runs/:id/reply`, sent from that reply box or with `factory reply`,
  and resumes the same session. The send-back comment box of TASK-20 is a separate
  control. Step prompts tell agents to
  ask rather than guess, narrow scope or substitute an easier task.
- **Human intervention and exception flows** (user, 2026-11-28). Work outside
  factory is allowed; these rules keep it from conflicting with a run:
  1. *Reopen a done task*: move it back to `ready` with the trigger assignee. A
     new run starts from the current base; its prompt includes the previous
     run's final summary and the user's comment on why it was reopened. Factory
     unchecks the acceptance criteria it had checked.
  2. *Continue a factory session interactively* (in vsagent or `claude
     --resume`): allowed whenever no factory step is running on it (the run is
     awaiting the human, blocked or done). Factory resumes a session only after
     the user acts in the web app, so the two never drive it at once.
  3. *Edit the worktree directly*: same rule as 2. On Approve or Send back,
     factory compares the worktree to the last verify; if it changed, verify and
     review run again first, as they do when base has moved.
  4. *Discuss design or the plan*: done outside factory, in a normal session in
     the main checkout, with the result recorded as task edits through the
     backlog CLI. If a task changes while its run is open, the review page says
     so and the next fix step gets the new version. Factory writes the
     Implementation Plan field only inside its own marked section, so later user edits
     are kept. Built (TASK-71.2, decision-1): factory also writes the approved plan
     (implementation plan and verification plan) at plan approval, in the claim step,
     still only inside its own marked section. The section heading still reads
     "Run N verification plan", and the section keeps the approved plan: the
     implement step (TASK-71.4) no longer writes to the field.
  5. *Change a task's status by hand while its run is open*: treated as Abort;
     factory stops, comments, and leaves the worktree for pruning. Exception
     (decision-1): moving the task to `active` while its plan awaits approval
     approves the plan.
- **Concurrency** (TASK-23): the engine processes runs concurrently. A run is in flight
  while its state is in `RESUMABLE_RUN_STATES`; queued, awaiting-human and blocked runs do
  not count. The global `concurrencyLimit` (config.yml, default 3) caps runs in flight
  overall and the project's `concurrencyLimit` (factory.yml, default 1) caps each project.
  The global `restartOnNewBuild` (config.yml, default true) lets factoryd restart itself, through
  the `factory restart` path, once the built code on disk (dist mtime under daemon, core and web,
  unchanged for a 10 s settle time) is newer than the code it runs and no step is running; the web
  app shows a notice while that build waits. mtime was chosen over the git sha because a merge
  without a build changes HEAD but not the running code.
  Before it stops itself, the watcher runs the new build's `cli.js help` (a build that does not load is
  never restarted onto), and failures back off from 1 to 30 minutes. A build that loads but fails during
  startup is covered by a backup: factoryd copies its own dist folders to `<home>/build-backup/` at start
  (dropped if dist changed while copying), and the restart starts that copy when the new build does not
  start, still failing the restart and reporting the reason in `build.error`. A factoryd running from the
  backup uses the repository's cli and dist for later restarts, so a fixed build is picked up. Rejected:
  retrying the new build (a build that always fails leaves no factoryd); restoring dist from git (dist is
  not committed); starting the new build before stopping the old one (both want the port and the
  database); doing nothing and documenting the risk (leaves the operator with no factoryd and no web app
  to see why).
  Within a project a merging run goes first, then a mid-flight run to resume, then queued runs by
  task priority and ordinal (from the watcher's task snapshot), then run id. After a start, every
  mid-flight run resumes in the first pass even above the limits; later, a run a reply, approval or
  send-back moves back into flight waits for a free slot and takes the next one before queued runs. Each run has its own abort signal;
  git and backlog writes stay serialised per main checkout by `mainCheckoutMutex`. Run
  summaries carry `queuePosition` and the web app shows it as "queued (#N)".
- **Restart**: steps are recorded before they start, with the claude child pid of
  agent steps. On SIGTERM/SIGINT factoryd aborts running queries, marks their steps
  interrupted, stops dev servers and watch children, then exits. On startup it stops
  any recorded child pid still alive (after confirming its command line), then
  reruns interrupted steps; an agent step resumes its session id with a note that
  the previous turn was interrupted and to check `git status` for partial edits. A blocked run
  resumed by the operator (`factory resume` or the web app's Resume) reruns its blocking step the same
  way: an agent step that stopped on a turn, wall-clock or budget limit resumes its stored session id with
  a note naming the limit; turns and minutes given with the resume apply to that step only and a budget
  is added to the run budget, recorded with who gave it. Startup
  also marks every step row still `running` as interrupted before the engine starts, so the
  database never claims work is running without a live factoryd. `factory restart` stops
  waiting for running work as soon as the factoryd it waits on is no longer alive, says so,
  and starts the new instance.

## 7. Session runner

- **Runners**: the Claude runner uses the Claude Agent SDK's `query()`, which
  spawns the SDK's bundled `claude` binary as a child process, so each step is a
  Claude Code subprocess driven over the SDK's stream. The reviewer should come
  from a different model family; decision 2026-11-28: add a Codex CLI runner
  (`codex exec` in a read-only sandbox, GPT models on the user's ChatGPT
  sign-in) and use it for the review role (`runners.review: codex`). Codex
  writes its native transcripts under `~/.codex/sessions/`, which vsagent reads.
  Both runners sit behind the `SessionRunner` interface. Longer term the runner
  should be provider-agnostic through a common protocol: candidates are ACP
  (Agent Client Protocol, from Zed, an agent-level protocol with adapters for
  Claude Code and Codex), AHP (Microsoft's Agent Host Protocol, a client-facing
  host layer above agent implementations, used by VS Code and GitHub), and
  vsagent's daemon JSON-RPC. Revisit when vsagent settles its own direction.
- One `query()` per agent step, closed when the step ends. Factory holds no idle
  session open, which avoids two live drivers on one transcript if the user resumes
  the session from vsagent. vsagent refuses to resume a session only while its
  process is mid-turn (see the vsagent integration reference).
- `cwd` is the run's worktree; `permissionMode: bypassPermissions` (decision 3a);
  the guard from section 5 is the one hook factory installs. The worktree is not a
  sandbox: an agent can still reach anything the user's account can. This is an
  accepted risk for the proof of concept; the guard and post-step check catch the
  failure that matters most (task-file edits).
- `settingSources` is set explicitly. The SDK default loads user, project and local
  settings, which would pull the user's global CLAUDE.md, hooks and plugins into
  every run and make runs less reproducible. Decision 2026-11-28: load `project` and
  `user` for now (not `local`); revisit when metrics comparisons need cleaner runs.
  Each step records the setting sources it used so runs with different sources can
  be told apart.
- The child environment is built from an allowlist (`worktree.envAllow` plus what
  Claude Code needs); `ANTHROPIC_API_KEY` is removed so CLI authentication is used. The init message's `apiKeySource` is stored on the step (`steps.auth_source`); `none` (CLI login) and `oauth` (subscription token) are the subscription, anything else is logged at warn and flagged in the web app.
- MCP servers are passed explicitly per step with strict MCP config, so the user
  source's MCP servers (chrome-devtools, screenpipe) and claude.ai connectors do not
  load into every step; the `tools` option does not remove MCP tools (spike Q4/Q5).
  Factory finds server definitions by name, read only, in the project's `.mcp.json`
  and the user's `~/.claude.json` (top-level `mcpServers` and the entry for the
  project's main checkout; the project wins a name clash), and the project's
  `steps.<role>.mcp` allow and deny lists pick which of them each step gets (for
  example chrome-devtools for verify), added to factory's own `factory` server. With
  no setting a step gets none. An allowed name that no file defines blocks the step
  with a reason naming it, and one that is defined but unusable (for example an http
  server with no url) blocks it with the reason (user, 2026-12-01). Factory never
  writes either file. A name defined in more than one place resolves project
  `.mcp.json` first, then the user's entry for the project's main checkout, then the
  user's top-level servers; Claude Code's own order differs. Factory also does not apply
  Claude Code's MCP approval lists (the allow and deny lists in its settings): factory.yml
  is the only gate. It does not expand `${VAR}` placeholders itself. The bundled Claude
  Code binary has `${VAR}` expansion for the command, args, env, url and headers of
  stdio, sse and http server configs (strings in the binary show it, and report "Missing
  environment variables" otherwise); A live run has not confirmed that it applies to
  servers passed through the SDK, and any expansion would read the step's allowlisted
  environment (`worktree.envAllow`), not the full environment.
- The user source also brings the user's skills, plugins, agents and SessionStart
  hooks (spike Q5: 83 slash commands with `user` against 56 without). Accepted for
  now under the 2026-11-28 decision; this is the first thing to drop if run metrics
  are noisy.
- The SDK's `maxTurns` and `maxBudgetUsd` both work on CLI-auth sessions and end the
  query with result subtypes `error_max_turns` and `error_max_budget_usd`. Both stop
  only after the turn that crosses the limit (`num_turns` reports limit + 1; the
  budget overshoots by one turn), so factory's wall-clock limit and its run-level
  budget check between steps remain the backstop.
- Model and runner per role from config. The reviewer uses a different model
  from the implementer, and a different model family once the Codex runner
  exists.
- Limits per step: turns, wall-clock minutes, and the run's remaining dollar budget.
  Factory aborts the query when a limit is crossed and moves the run to `blocked`.
- Verify's report comes only from the `submit_report` tool (TASK-127). Verify's session sets no
  `outputFormat`, so the SDK's early output, the final `structured_output` and a fenced json block
  in the result text have no path to a report; plan, review, implement, fix and base-tests keep the
  structured-output contract. The tool is on the always-loaded `factory` MCP server beside
  `ask_operator` and `save_check`, and advertises the report's top-level fields with their JSON Schema
  but accepts any value for each: the SDK checks arguments before a handler runs and answers a bad
  call with an error that has no field paths and is not counted, so factory does the checking itself
  (`engine/verify-submission.ts`, the same function the engine runs again before it publishes). A
  rejected call answers `accepted: false` with every error (path, reason, what to fix in the
  report; never advice to change a verdict, status or exit code), and the session corrects and
  resubmits in the same session, round and evidence folder. Three submissions in all per verify
  step; the count is stored as `run.verifySubmission` events (outcome, attempt, a few short reasons,
  never the report), so an interruption, restart or question cannot reset it, and an operator
  resume starts a fresh count like the step attempt limit. Only an acceptance writes the report (on
  the step row, in one transaction with its event, after checking that none was accepted yet);
  calls run one at a time, and a call after acceptance or after the limit is refused without a
  write. A worktree change, an abort or a stopping engine refuses a call without using a
  submission, and the run blocks as before. A third rejection, a rejection that no resubmission
  can fix (the test log is missing, empty, changed or not a transcript) or a session that ends
  without an accepted report blocks the run with the attempt count and the last paths and
  guidance. A truthful report of a failing check, failing tests or `driveGuidance.found: false` is
  accepted; the engine then blocks or starts a fix round as before. After an acceptance the runner
  ends a session that sends no final result after the same grace period, as a success with no
  output (`SessionRunInput.isSubmissionAccepted`). A restart after an acceptance publishes the
  stored report without a new session or a test rerun. Missing observations, dropped frames and
  downgraded evidence stay in `evidence.ts` and never cause a rejection. Rejected alternatives:
  keeping `StructuredOutput` and adding a second tool (two ways to produce a report, and the SDK's
  early output could still bypass acceptance); counting in memory (a restart would reset the count
  or publish twice); a fresh session per attempt (it loses the context and evidence that make the
  correction cheap); rejecting unlisted failure names without a count (the agent could loop).
- A session that has returned its structured output but sends no final result (the CLI
  waits for background shell tasks) is ended after a grace period (30 s): factory kills the
  session's process tree, keeps the output and records exit subtype
  `factory_ended_after_output`; the step notes say the session was ended after its output.
  Implement, fix and verify prompts tell the agent not to leave background commands running.
  Implement and fix prompts also tell the agent to leave live app demonstrations to the verify step unless a criterion can only be checked that way while coding, and to delegate broad searches and side work to subagents (TASK-76); only top-level responses count against the step turn limit.
- Recorded per session: session id, model, start/end, `num_turns`, `duration_ms`,
  `duration_api_ms`, `total_cost_usd`, exit subtype, and tokens from `modelUsage`
  (the top-level `usage` can be all zeros, as on a budget stop). With CLI
  authentication the cost is an API-equivalent estimate (`costBasis: "list"`).
- Store the raw SDK cost on each step. For display and run budgets count only
  increases over earlier snapshots of the same session in this run. A lower
  result cannot refund spend. Missing session IDs count separately. A genuine
  reset within a session can understate spend until it passes the previous peak.
  SDK maxBudgetUsd applies to the current call, so pass remaining dollars unchanged.
- The SDK spawns its bundled native `claude` binary as a direct child; it exits about
  a second after the result message, and its `~/.claude/sessions/<pid>.json` entry
  is removed with it. The pid in that file is the child pid factory records.
- **Naming**: vsagent shows Claude's generated `ai-title`, which overrides the first
  prompt; in the spike the `[factory]` prefix was dropped every time (the task id
  survived only because the model kept it). A first-prompt prefix is therefore not a
  reliable marker. Factory's web app is the authoritative list of factory sessions.
  Resolved (TASK-32): the runner sends `/rename [factory] <task-id> <step>` as the
  first message of a streaming prompt; Claude Code writes the `custom-title` line
  itself (vsagent ranks it above `ai-title`). The rename produces its own result
  message, so the step's result is the second one. Factory itself never writes to
  Claude Code's transcripts.
- Claude Code's auto-memory path for a worktree session is the main repo's
  (`~/.claude/projects/<main-repo-slug>/memory/`), so an agent could write memory
  shared with the user's own sessions in that project. Decision 2026-11-28: auto
  memory is disabled for factory sessions, through the `autoMemoryEnabled: false`
  setting passed in the SDK's `settings` option (TASK-32).
- **Session logs** (user requirement, 2026-11-28): every agent session, including
  its subagents, keeps the provider's native transcript exactly as an interactive
  session would (Claude Code: `~/.claude/projects/<slug>/<session-id>.jsonl` plus
  its `subagents/` folder; Codex: `~/.codex/sessions/`), so the user can read
  it in vsagent. The runner leaves
  the SDK's `persistSession` at its default (true) and never redirects
  `CLAUDE_CONFIG_DIR`. Each step records its session id, which is the link from
  a run to its transcripts. Showing transcripts in factory's own task view comes
  later.
- vsagent shows a factory session as `running` while its process is alive and
  `done` after it exits, grouped under the main repo. Its `sessions.list` takes 2 to
  12 s with about 1,370 sessions, so factory tracks live status itself from the SDK
  stream and never polls vsagent.
- The runner sits behind a `SessionRunner` interface so a vsagent-daemon-backed
  runner (factory as a vsagent JSON-RPC client) can replace it later.

## 8. Verification and the human review loop

Verification has two jobs. Factory checks that the agent did the work properly,
and then it shows the work to the human so they can check it matches what they
meant. The second job is the core loop factory exists to support; the first job
makes it cheaper by catching what can be caught before a human spends time on it.

Most of this is guidance in step prompts. Current agents follow instructions
well enough that factory adds a schema, step or workflow state only where a
failure has actually been seen (user, 2026-11-28).

### 8.1 Checking the agent's work

Before a run reaches the human, it should be checked for:

1. **Completeness**: every part of the task is done, including each acceptance
   criterion and Definition of Done item.
2. **Edge cases**: the cases the task implies without listing them, such as empty
   or invalid input, error paths, and other entry points to the same feature.
3. **No regressions**: existing functionality still works, including behaviour
   near the change that the test suite does not cover.
4. **Standing repo rules**: the project's CLAUDE.md, AGENTS.md and the task's
   Definition of Done were followed, for example updating docs or memory files.

These depend on the task, so they cannot be a fixed list in `factory.yml`. The
implementer runs the project's checks (test suite, lint, type check) as part of
its work and saves their output as evidence, and the verify agent reruns the
test suite as a backstop hard check (decision 2026-11-28). The rest comes from a
**verification plan** the plan step writes and the operator approves before
coding starts: how each acceptance criterion and DoD item will be shown, which edge
cases it expects, which nearby features to re-check, and what evidence each
check should produce. The implementer works from the approved plan, and asks the
operator before it departs from it materially (section 6, operator questions).
Factory writes the approved plan into the task's Implementation Plan field at
approval, under its own `## Run <id> verification plan` heading: a rerun of the same
run replaces only its own section, a new run appends one, and text outside those
sections (the operator's) is never changed. The merge happens when the write is
applied, so it also holds for writes queued while the main checkout was off its base
branch. The implementer saves check output to the run's evidence folder from the
shell. Verify and review get the approved verification plan from the plan step's
stored output. The verify step works through it; the reviewer judges the result
against it, checks the standing rules (4) against the diff, and says what the plan
missed. Built (TASK-71.4): implement no longer saves `verification-plan.md` or
returns a plan, and the `Plan file:` notes line is gone.

Before it writes the verification plan, the plan step reads the repo's verification
skills under `.claude/skills`, CLAUDE.md and AGENTS.md, so it knows how the repo can
exercise its running app. It strongly prefers at least one check in the running app
with a screenshot, CLI transcript or HTTP response, even for a change with no UI. That
is a preference: a plan with tests only says why, and the operator can send it back
(2026-12-09, after the TASK-82.4 verify relied on unit tests alone).

Built (TASK-82.1, decision-3): the plan step's prompt and output schema
(`VERIFICATION_PLAN_CONTENT_INSTRUCTION` in `engine/plan.ts`) require the verification
plan to hold a `### Scenarios` list (user flows including error and empty cases, each with
its steps) and a `### Expected methods` list naming observed, test or read for every
acceptance criterion and DoD item. The plan stays one markdown field, so the operator
sees and approves it as before and verify and the evidence step read it from the stored
plan output. Built (TASK-122.6): the plan step also returns the scenarios and the expected
methods as lists (`scenarios`: name, one-line spec and steps; `expectedMethods`: kind, number
and method), and the `verificationPlan` markdown no longer repeats them. Factory renders them
back under `### Scenarios` and `### Expected methods` (`verificationPlanMarkdown` in
`engine/plan.ts`) wherever it hands the plan text on, and the plan page shows them. A plan
stored before this change has no lists and keeps its markdown. Plan approval writes one should
per scenario step, verify answers each by id and the evidence page reads the methods; see
`run-statements.md`, build step 5.

Built (TASK-82.4): the review step's output schema (`reviewReportSchema` in `engine/review.ts`)
adds `problems` (title, severity, group, requirements, expected, actual, comments, proposed
fix) and `decisions` (sentence, severity, requirement or "not asked for", context). The review
prompt no longer asks for a verdict per criterion and asks the reviewer to state any
disagreement with the verify report in that problem's comments. `review` (markdown),
`blocking` and `summary` stayed then, since the fix loop and notes read them (TASK-122.4 removed `blocking`: it is computed from open red problems, and each problem has `next`); both new arrays
default to empty so reports stored earlier still parse. Merging verify and review output
into the page is TASK-82.5, below.

Built (TASK-82.5): the evidence step writes evidence.md in the order of
`evidence-presentation.md`. Review's problems pass through; verify results, the
walkthrough and the base-test comparison produce further problems, which fold into the
review problem naming the same requirement (the more serious severity and group win).
A pass with no accepted proof, a qualified pass, a pass by method none, a flaky or
unreported result, a wholly unobserved walkthrough scenario (red for the first scenario,
the main flow, yellow for later ones) and failures not compared with base are 🟡 under
Unobserved or weakly checked. Where verify reported a pass and review found a bug or gap
on the same requirement, the problem's Comments say so without naming an agent. A
requirement that can only be checked after merge is flagged by the optional
`checkAfterMerge` field (verify entry or review problem) and becomes a 🟡 problem under
Unobserved or weakly checked (also when review gave it another severity) and one Check
after merge line per distinct check, listing every requirement it covers (so one check text never makes two tasks). Requirements match across reports by id ("AC 5", "Acceptance criterion 5", each number of "DoD 1 and 2", "Definition of done item 1") or by their whole normalized text. A failing check or a test that fails only on this change is 🔴 under Wrong or missing. Built (TASK-122.6): comparing the method with the one the approved
plan names (`expectedMethods`; Coverage marks a pass by a weaker method, by `METHOD_STRENGTH`
observed over test over read, as weak, in addition to a pass by method none or a qualified
pass). Not yet built: one Coverage row for the plan's
edge cases (each reported check has its own row). The web app's view of the page is
TASK-82.6.

Built (TASK-82.7): follow-up tasks for the Check after merge lines. The evidence step stores
the lines as a `run.checkAfterMerge` event. They become tasks at merge close-out, after the
merge succeeds and not inside `approveRun`, so a refused merge leaves no tasks behind and a
second Approve cannot duplicate them. Each line makes one To Do task with no assignee (no agent
run starts), titled `Check after merge: <check>`, linked to the run's task by a dependency.
`--parent` is not used because it would turn the original task into a feature parent and change
its merge target. A `run.followUpCreated` event per line keeps a restart from creating a task
twice, and the new task files go in the `Close TASK-N` commit so the main checkout stays clean.
A failed create is listed in the close-out problems, with the check text so it is not lost, and does not stop the run finishing; it is not retried. Runs that were already awaiting approval before this was built have no stored lines and get no follow-ups.

An agent's claim that a check passed is never accepted on its own; each result
cites an artifact. The evidence reports a result per acceptance criterion and
DoD item, and on Approve factory checks the ones shown as passed in the task.

### 8.2 Presenting the work for the human's intent check

Only the human can say whether the work matches their intent. A task description
records intent imperfectly, and an agent can meet every listed criterion and
still build something other than what was meant. Factory's part is to show the
full scope of the change in a form that is fast to review, and to make
correction cheap.

- **Full scope**: everything the run changed, including changes the task did not
  ask for (refactors, dependency or config changes, deleted code, docs). The
  reviewer calls out the unrequested ones, and the presentation shows them first.
- **Shown, with evidence**: each claim about behaviour is backed by whichever
  artifact shows it fastest: a screenshot, a short screen recording, a terminal
  transcript, test output.
- **Easy to digest**: first what changed from the user's point of view, then
  evidence per acceptance criterion, then deviations and judgment calls, then the
  diff. A typical task should be decidable in a few minutes.
- **Correction**: the human sends the run back with a free-text comment, and the
  next presentation shows what changed in response.

The run's review page in the web app (section 9) is the only presentation
surface for now.

Planned (decision-3): the evidence page follows
`_memory/knowledgeBase/designs/evidence-presentation.md`, which serves four
reviewer goals: confirm the checks covered the whole of the requirements, surface
what needs human judgment, show the user flows, and compare the result with what
the operator meant. The design assumes the operator approves 90% or more of runs
as-is, so a clean run must read in seconds; later, an auto-merge score with an
operator-set threshold may merge such runs without review (user, 2026-12-08).

### 8.3 Mechanisms (initial design)

There is no separate command verifier (decision 2026-11-28): running the checks
is part of the implementer's deliverable. The verify step is one agent session
with three jobs (user, 2026-12-01):

1. Prove that the task's requirements were met: each acceptance criterion and
   DoD item, worked through from the verification plan.
2. Prove that nothing else broke and that the repo's working agreements were
   followed.
3. Hand that proof to the operator as evidence, packaged in the format factory
   presents, so the operator can compare it against what they meant.

Factory does not prescribe how the app is exercised (headless or headful, in a
browser, a VM, a terminal, API only) or how the related features and state are
tracked. That is the repo's responsibility, stated in a verification skill or
its own agent guidance (CLAUDE.md, AGENTS.md). The verify agent reads the task
and the repo to decide what evidence to produce and how. When the repo has no
such guidance, verify blocks the run and says what is missing (TASK-82.3): a
repo that gives verify no documented way to drive the real app (a verification
skill, or instructions in CLAUDE.md or AGENTS.md) cannot produce the walkthrough of
user scenarios. Factory checks this twice. Before the session it looks for
`verify.app.instructions`, a non-empty `SKILL.md` under `.claude/skills/<name>/`, or a
non-empty CLAUDE.md or AGENTS.md in the worktree (it cannot tell which skill is a
verification skill, so any skill passes). After the session it blocks when the report's
`driveGuidance.found` is false, which is how the agent says the guidance it found did not
tell it how to drive the app. That guidance
also decides how each scenario is captured (screenshot, recording, terminal
session, log excerpt). The verify-factory skill's scratch project seeds its own
CLAUDE.md for this reason, so a seeded agent task passes verify without edits. The project's config
supplies only what factory itself has to act on: the test command, under
`verify.app` an optional dev server command that factory starts first (with its
URL) and a pointer to the repo's guidance, and, under `steps.verify.mcp`, which
MCP servers the session gets.

The verify agent reruns the test suite as a backstop and cites an artifact
(screenshot, recording, transcript, test output) for each result; a result
without one is `fail`. A diff hunk (file and line range at the run's commit) also
counts as proof (TASK-63, resolved in TASK-82.3): factory accepts it when the path is a plain
repo-relative path, the file exists at HEAD and the cited lines include a line changed since
the base commit (`git diff -U0 base HEAD`); an uncited pass, or one whose hunks do not check
out, is a `fail` with the reason in the note. Factory does not decide which requirements are
about docs, config or code structure; the verify prompt says so and the reviewer judges it.
Each report entry carries a status (pass, fail, not met, not reported, not applicable, flaky,
reason wrong, qualified pass with a qualifier), a method (observed, test, read, none), a
quoted proof excerpt and a note. The stored result stays pass or fail (pass, qualified pass
and not applicable are stored as pass; every other status as fail), with status, method and
proof in the note, so no database migration was needed. The report also carries the
walkthrough (per scenario, a frame per step or a Not observed text) and the agent's
decisions; factory checks each frame file like an artifact, turns a bad one into Not observed
and writes both into evidence.md. The test run is recorded in the report's `testRun` (command,
exit code, the log's path in the evidence folder and, when the exit code is
not 0, `failures`: each failing test as named in the log), but factory fills command, exit code and
path itself from its own run (TASK-126): the agent returns only `failures` and `excerpt`. Agents run checks
through the factory `save_check` tool, which writes the command first and the exit
code last into the log, so an empty typecheck log still shows the check ran; a check
whose only logs are empty is reported "not reported". When the rerun failed, factory
reruns the listed failures on the run's base commit (TASK-82.2, operator decision
2026-12-09): a small `base-tests` agent works in a detached worktree at the base commit,
reads the repo's own files to learn how to run a subset of tests and reports which still
fail, and factory records each failure as "already failing on base" or "new" (a test the
agent did not report is "not checked on base" and blocks like a new one). New failures start a fix round with source `verify` (TASK-85, user, 2026-12-10) and block the run only when no automatic round remains; failures that
already fail on base show in a "Test failures compared with base" section of evidence.md.
When `verify.tests` is set, factory runs that exact command itself (TASK-126, operator-approved plan, 2026-12-18):
in `RunEngine.verify`, in the run's worktree, after the dev server is ready and the round's baseline snapshot is
taken and before the session starts, with the project's environment allowlist (`worktree.envAllow`), the per-step
minutes budget as its time limit and the engine's abort signal. The run is a `test-run` step row in the round; its full
output goes in the round's evidence folder as `test-run.log` (`test-run-<n>.log` for a later run of the same round), in the
`save_check` format (command first, exit code last). A nonzero exit is a result handed to verify, not a block. A timeout,
a command that cannot start or is killed, a missing or empty log, or a log without its command line and exit footer blocks
the run before any session starts and is never a pass; an engine stop leaves the row interrupted so the command runs
again after a restart. Verify gets the command, exit code and log path in its prompt and reads the log; it does not rerun
the command and may not change the log (the guard hook refuses file-tool writes to it, `save_check` refuses its name, and
factory blocks the run if the log's sha256 differs after the session). `save_check` stays available for extra checks, which
do not replace the factory run. A complete result is reused within a round (after a question and reply, a block and a
resume) only when the command (trimmed), the worktree revision (HEAD and a hash of the worktree snapshot taken after the
run) and the log's bytes are unchanged; a new round, a changed command or a new commit runs the command again under a new
log name that leaves the earlier log in place. When the exit code is not 0, factory blocks the run if the failures are not
listed or are not in the log (ANSI codes are stripped before the match), then compares them with the base commit as before.
Rejected: TASK-103's requirement that the verify agent run the backstop and report command, exit code and transcript
(run 90 blocked despite exit 0 because the agent combined PATH setup, `test-isolation.sh` and `pnpm -r test`; run 58 omitted
`testRun` although it had the log), and re-running the setup commands before the factory run (a new round already has its
own folder and rows, so stale evidence is never reused). The agent may write only to the run's evidence folder, never to the
worktree: the guard hook limits its file tools to that folder, and because Bash
cannot be limited by pattern, factory compares the worktree before and after the
session (HEAD, and every changed or untracked file that git does not ignore) and
blocks the run, listing the paths, if anything differs. The comparison also covers
git state that `git status` does not show: files marked assume-unchanged or
skip-worktree, the shared git dir's `info/exclude` and `hooks`, and the branch HEAD
names. It is made against a baseline taken once per run, after the dev server is ready
on the first attempt, so an edit before an interruption is still caught and files the
dev server writes at startup are not counted; the check also runs when the session
fails or hits a limit, and the block reason lists the paths next to the original reason.
The rerun's `command` must equal `verify.tests`, and the transcript must be non-empty,
written during the verify step, and not factory's dev server log or the implementer's
`verification-plan.md` (which the guard also refuses to let verify change). The dev server's log
goes into the evidence folder as `dev-server.log`.

A project-owned pipeline such as vsagent's `pnpm verify-cloud` (E2B desktop VM)
runs because the repo's guidance tells the verify agent to use it; there is no
separate verifier kind for it (decision 2026-11-28).

Before and after comparisons against base are deferred.

A project-local verification skill, as produced by the user's
`create-verification-skill` skill (`.claude/skills/verify-<app>/`), is optional
but strongly recommended when onboarding a project. Factory does not parse it;
sessions read it like any other skill. It documents how to launch, check and drive
the real app and capture evidence, plus a feature map that helps pick nearby
features to re-check. Its proof standards apply to factory's evidence: exercise
the real user path, capture the action and the resulting state, verify side
effects, and keep evidence after cleanup.
Factory's own repo has one at `.claude/skills/verify-factory/` (TASK-61); `verify.app` and the
verify step prompt do not point at it yet. Its demos use `factory restart --now` or a short
`--wait-timeout` (its `lib.sh` adds one to a bare `restart`), and its `cleanup.sh` also stops
any `factory restart` still pending for the scratch home.

The evidence for a run lives at `~/.factory/runs/<run-id>/evidence/`: the
verify agent's markdown write-up, the artifacts it cites (including the transcript of
its test rerun), and the check output the implementer saved. The only structured part is a pass or fail per
acceptance criterion and DoD item, each linked to its artifacts, which the review
page arranges evidence by and which factory uses to check them in the task on
Approve. Git sha and cost come from the run and its steps (decision 2026-11-28).
The verify session hands its report in through the `submit_report` tool (TASK-127,
below): the write-up, one result for each acceptance criterion and DoD item (numbered
the way the task numbers them, with the artifacts that show it and a note), and any
named checks it ran besides. Factory stores the accepted report on the verify step. In the evidence folder
factory keeps two names for itself: `evidence.md` and the `factory/` folder (the
git log, diffstat, uncommitted changes and setup logs it captures). The agent may
save anything else there and cite it, but may not cite factory's own files. Once the
verify step is done, factory checks each cited artifact (it must be a real file
inside the evidence folder), turns a pass with no valid artifact into a fail, marks
every item the report left out as failed with "no result reported", stores the
results on the run, writes `evidence.md` and appends the summary to the task.

A summary goes into the task's Implementation Notes, with links to the run's page
in the factory web app; notes never contain absolute or home paths. Factory does
not copy artifacts into the branch. A project that wants evidence committed, as
vsagent does under `docs/verify-evidence/<task-id>/`, has its agents do it as one
of its repo rules.

## 9. Web app

Served by factoryd on 127.0.0.1. Live updates over server-sent events. Every API
request carries a token from `factoryd.json`, and Host and Origin headers are
checked, so other pages open in the browser cannot trigger a merge.

- **Auth**: the token is presented as a bearer header or as an HttpOnly,
  SameSite=Strict cookie. `factory open` opens `/?token=<t>`, which sets the cookie
  and redirects to `/`, so the token never stays in the address bar (user decision,
  2026-11-28). The cookie it sets is `factory_session_<port>`, holding a session secret
  kept in `FACTORY_HOME/session-secret` (owner-only, created on first start) with a
  400-day Max-Age, so the browser stays signed in across factoryd restarts while the API
  token still changes per start; to sign every browser out, delete `session-secret` and
  restart factoryd (TASK-52). Browsers do not scope cookies by port, so other local HTTP
  services on 127.0.0.1 receive this cookie and could replay it until `session-secret` is
  deleted; the per-start token cookie was sent to them too, but its value expired at the
  next restart.
- **Live events**: `/api/events` sends one SSE message per committed store write,
  named `run`, `step` or `event`. Run and step messages carry the row summary the
  UI shows, so it does not refetch, except that a `run` message with state
  `awaiting-human` makes the board refetch that project's tasks, because the message
  has no question text (TASK-20); event messages use the store event id as the
  SSE id.

- **Multi-project**: every view spans all configured projects by default and can
  be filtered to one. Every task, run and question is labelled with its project,
  and URLs carry the project (for example `/p/<project-slug>/t/TASK-12`).
- **Board** (the landing page): projects, all their tasks (one card per task
  showing its current run's state; every task, not only factory's: user,
  2026-11-30), warnings (invalid config, watcher
  down, auto_commit on, main checkout off base). Runs
  waiting on the human (ready for review, an agent question, blocked) are
  highlighted, and an agent question can be answered inline from the board.
- **Runs**: active and recent runs with current step, elapsed time and cost.
- **Task page** (one per task): the current run's review page, with earlier runs
  listed and each step linking to its session as the transcript file path (an
  in-app transcript viewer is TASK-42). The review page is a single
  scrolling page in the order section 8.2
  describes: what changed from the user's point of view; unrequested changes;
  evidence per acceptance criterion and DoD item; deviations and open questions
  from the agent; the reviewer's review; the diff against base, file by file, in
  the app. Screenshots and recordings show inline next to the criterion they
  prove, and open full size in a viewer. An open agent question, with a reply
  box, sits at the top. Task description, step timeline (session ids, model,
  duration, cost) and decision history follow below. Actions: Approve (merge),
  Send back (comment box, starts a fix round), Abort (with a confirm step, offered for any open run that is
  not blocked, waiting for plan approval or merging), and Resolve merge conflicts (an optional guidance box; shown next to Send back on the task page and next to Approve on the board card, only for a run whose merge was refused for a conflict; TASK-136). Built: engine and `POST /api/runs/:id/send-back` (TASK-31),
  buttons (TASK-20). The Needs you strip on the board shows an agent question with a reply box. Each decision shows how long the run had waited for the human.
  Built (decision-1, TASK-20 adds Send back with a comment): a run waiting for plan approval shows the plan as
  evidence (the plan, the agent's verdict on any existing plan and why, the context
  list with missing paths flagged) with Approve plan and Abort. The board marks it
  as waiting for plan approval, apart from runs ready for merge review.
  Planned (decision-3): the evidence part of the review page takes the order in
  `evidence-presentation.md`: scorecard, problems, check after merge, decisions the agent made,
  walkthrough, coverage, then the narrative and costs collapsed. It is read-only;
  per-item replies arrive with the batched inline comments below.
  Built (TASK-82.6): the web app rewrites the rendered page after sanitizing (`presentEvidenceHtml`
  in `packages/web/src/lib/evidence.ts`): severity dots become labelled spans, each problem
  becomes a block ending in an empty reply slot (for TASK-37), and walkthrough image frames
  become figures with a caption that open the full-size file in a new tab. The file list sits
  in a closed `details` block (open when there is no evidence.md). Every rewrite fails open: if
  a marker from the core generator is not found, that part stays plain markdown. The drift
  trade-off: a format change in core's `renderEvidenceMarkdown` drops the layout with no error
  until the web markers are updated, and `evidenceGenerator.test.ts` in web runs the real generator output through the layout and catches it. The
  sturdier option, not taken, is core emitting structured data or HTML for the page.
- No notifications outside the app for now (decisions in this section: user,
  2026-11-28).
- **Metrics**: per-step and per-run time and cost, grouped by factory version and
  project (section 10).
- Later: inline comments on evidence and diff lines, collected as a draft and
  submitted together like a GitHub pull request review.

### 9.1 Docs screenshots

The web app guide's images are regenerated by `verify-factory/scripts/screenshots.sh` from a committed fixture
(`.claude/skills/verify-factory/fixtures/docs/`) replayed into a scratch factoryd. The fixture is recorded once by
`record-fixture.sh` from real Haiku runs (a finished run with evidence, a question, a plan awaiting approval, a blocked
run); `packages/daemon/src/fixture.ts` exports and loads it (store rows with machine paths replaced by placeholders,
evidence files, and an archive of the scratch project with the run branches). The loader runs while no daemon runs on
the home, keeps recorded run ids, and inserts events as processed, so the engine starts no agent. The browser clock is
fixed just after the recording so relative times do not change between refreshes.

Rejected: running agents on every refresh (costs money each time); hand-built data like the engine's run-37 fixture
(built from a mockup, not recorded, and holds report objects rather than store rows); copying rows out of
`~/.factory` (the screenshot tooling must never touch it, and it would put private project data in a public repo).
Known limit: recorded agent output is kept as recorded, so it can show the recording user's account name (for
example in an `ls -l` line); re-record on a machine where that is acceptable.

Docs freshness (TASK-98.8, user decision 2026-12-11): the mechanism for now is the project skill
`.claude/skills/update-docs/`, which maps source areas to docs pages and tells an agent how to check, update and when to
refresh screenshots. It is instructions only, so factory's implement and verify steps and interactive sessions share it.
A GitHub pre-release workflow comes later (TASK-120) and will reuse the skill unchanged. Rejected: a generated API or
CLI reference (the pages are hand-written for readers); a test that diffs docs against code beyond the existing
`docs.test.ts` configuration check (prose cannot be compared mechanically).

## 10. Metrics

Each step row stores: run, role, model, factory version (git sha of factory),
started/ended, wall-clock, turns, tokens by kind, cost, outcome. Run-level derived
values: total cost and time, automatic fix rounds, human send-backs, time spent
waiting for the human, outcome (merged, aborted, blocked). Exported as JSONL from
the CLI for offline analysis. Budgets per run are enforced from the same numbers.

## 11. Package layout

pnpm workspace, TypeScript, vitest.

- `packages/core`: config, backlog adapter, git/worktrees, store, engine, runner
  interface with Claude and Codex runners, verify step, evidence writer. No HTTP.
- `packages/daemon`: factoryd entry, process lifecycle, HTTP API and SSE, CLI.
- `packages/web`: React + Vite single-page app, built into static files that
  factoryd serves.

## 12. Open questions

1. Resolved 2026-12-05 (user): concurrency limits are configurable globally (`concurrencyLimit`
   in config.yml, default 3) and per project (`concurrencyLimit` in factory.yml, default 1).
   Built in TASK-23.
2. Resolved 2026-11-28: `auto_commit: true` is allowed with a warning.
3. Resolved 2026-11-30: vsagent registers no URI handler, so the task page shows
   the transcript file path; an in-app transcript viewer is TASK-42 (user decision).
4. vsagent's PR-based workflow: whether the review record should mirror to GitHub
   PRs for that project later.
5. Resolved 2026-11-28: merge in a temporary worktree of base, fast-forward the
   main checkout only when clean and on base; the main checkout stays on main.
6. Resolved 2026-11-28 for now: setting sources `project` and `user`.
7. Adding `factory.yml` to a managed repo is a change to that repo and needs the
   user's approval per project.
8. Runner protocol for a provider-agnostic runner: ACP, AHP or vsagent's daemon
   JSON-RPC (section 7).

### Spec Review preview (TASK-131)

Keep the existing manual approval gate and the blocking planning question. Investigate all user-facing paths before proposing behavior. A shared code path alone does not grant permission to change a second workflow. New plans require a concise specSummary. Factory snapshots actual answered planning questions at each version and supplies them to revisions and implementation. The implementation and verification text remains the technical handoff. Old plans open expanded. TASK-128 owns authoritative decision links and supersession in Statements. Avoid a temporary second decision store.

Review receives the path of the current evidence directory alongside Verify results so it can check cited artifacts outside the worktree.
