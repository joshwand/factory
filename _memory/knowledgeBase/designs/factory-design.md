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
integration, Codex sessions, automatic task creation or planning.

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

## 3. Components

```text
                      +------------------- factoryd (Node) -------------------+
 project A backlog/ --| watcher --> trigger --> engine --> session runner -----|--> Claude Agent SDK
 project B .backlog/ -|   (backlog --watch)       |    \-> git/worktrees       |      (sessions in ~/.claude,
                      |                           |    \-> verifiers           |       visible in vsagent)
                      |  backlog writer <---------+    \-> evidence writer     |
                      |  store (SQLite)   <-------+                            |
                      |  HTTP API + SSE --------------------------------------|--> web app (browser)
                      +-------------------------------------------------------+
factory home: ~/.factory (FACTORY_HOME override): config, state.db, runs/, worktrees/, logs
```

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
models: { implement: sonnet, review: opus, fix: sonnet }
budgets: { perRunUsd: 10, perStepTurns: 80, perStepMinutes: 45 }
review: { maxFixRounds: 2 }
worktree:
  copyFiles: [".env"]            # copied from the main checkout
  setup: ["python -m venv .venv", ".venv/bin/pip install -r requirements.txt"]
  envAllow: ["HF_TOKEN"]         # variables passed through to sessions and commands
verify:
  - kind: commands
    commands: ["python -m pytest -q"]
  - kind: driver
    start: "./dev-webui.sh --port {port}"
    url: "http://127.0.0.1:{port}"
    instructions: "Use the verify-studio skill."
    mcp: [chrome-devtools]
```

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
  empty, otherwise factory reverts that path and flags the run.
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
    newly enters `ready` with the trigger assignee.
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

```text
queued -> claimed -> worktree -> prepare -> implement -> sync -> verify -> review --(blocking findings, rounds left)--> fix -> sync -> verify -> review ...
                                                          |
                                                          +--(clean, or rounds exhausted)--> evidence -> awaiting-human
awaiting-human --approve--> merge -> done
awaiting-human --send back (comment)--> fix -> verify -> review -> ... -> awaiting-human
any agent step --asks the operator--> awaiting-human (question) --reply--> same session resumes
any step --error / budget exceeded / abort--> blocked (task gets a comment; run visible in web app)
```

- **claimed**: task set to `active`, provenance comment added.
- **worktree**: `git worktree add` of a new branch `factory/<task-id>-r<run>` from
  the base branch, under `~/.factory/worktrees/<project-slug>/<task-id>-r<run>`.
  A real linked worktree is required for vsagent to group the sessions under the
  project; placing it outside the repo avoids touching the project's `.gitignore`.
  `factory worktrees prune` removes worktrees and branches of aborted or blocked
  runs past a configured age.
- **prepare**: a fresh worktree has no installed dependencies or untracked config.
  Factory copies the configured files from the main checkout and runs the setup
  commands in the worktree; a failing setup blocks the run.
- **sync**: before each verify the run branch is updated from base in the worktree,
  so verification covers what would be merged. A conflict becomes a fix step with
  the conflicted files listed, then verify and review again.
- **implement**: a session with the task's description, acceptance criteria,
  definition of done and references, plus the project's own CLAUDE.md/AGENTS.md
  (loaded through the project setting source). The agent writes a verification
  plan before coding (section 8.1), commits at checkpoints and ends with a
  structured summary (what changed, what was verified, what is left, the plan).
  Until verify and review exist (m1), a finished implement step moves the task to
  `review`; afterwards the evidence step owns that transition.
- **verify**: factory runs the project's verifiers itself, and the driver works
  through the verification plan (section 8). An agent's claim that tests pass is never
  taken as verification.
- **review**: a separate session on a different model reads the diff against base,
  the task, the verification plan, the verify output and the project's
  CLAUDE.md/AGENTS.md. It returns a markdown review, calling out changes the
  task did not ask for (section 8.2), and one flag saying whether anything in it
  blocks merging; the flag is all the fix loop needs (decision 2026-11-28). The
  reviewer
  cannot edit files: its session is restricted with the SDK `tools` option to
  read-only tools and the diff is passed in the prompt.
- **fix**: resumes the implement session (`resume: <session-id>`) with the blocking
  findings, or the human's send-back comment. Capped at `review.maxFixRounds`
  automatic rounds; human send-backs are not capped.
- **evidence**: assembles the bundle, appends its summary to the task notes, sets
  the task to `review` (Pending Review).
- **merge**: on Approve, if base moved since the last verify, factory syncs and
  reruns verify and review first. It then merges the branch into base with a merge
  commit (`--no-ff`), built in a temporary worktree of base (decision 2026-11-28).
  The main checkout is then fast-forwarded only when it is clean and on base; if it
  is not, the merge waits and the web app says why. Factory never switches the main
  checkout's branch, and it treats the main checkout being on any branch other than
  base as a project warning, because task edits (and auto_commit commits) land on
  whatever branch is checked out. After merging it
  sets the task `done`, adds a final summary and removes the worktree and branch.
  While the merge waits for the main checkout, the merge commit is kept at
  `refs/factory/pending-merge/<branch>`; a retry re-merges against the current base
  tip.
- **Operator questions**: any agent step can stop and ask the operator a
  question or raise an issue (user requirement, 2026-11-28), through a small
  factory-provided MCP tool that records the question and tells the agent to end
  its turn. The run waits in `awaiting-human` with the question shown on its page
  and as a task comment; the reply goes through the same comment box as a
  send-back and resumes the same session. Step prompts tell agents to ask rather
  than guess, narrow scope or substitute an easier task.
- **Concurrency**: the engine runs one run at a time until the run queue task adds
  configurable limits.
- **Restart**: steps are recorded before they start, with the claude child pid of
  agent steps. On SIGTERM/SIGINT factoryd aborts running queries, marks their steps
  interrupted, stops dev servers and watch children, then exits. On startup it stops
  any recorded child pid still alive (after confirming its command line), then
  reruns interrupted steps; an agent step resumes its session id with a note that
  the previous turn was interrupted and to check `git status` for partial edits.

## 7. Session runner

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
  Claude Code needs); `ANTHROPIC_API_KEY` is removed so CLI authentication is used.
- MCP servers are passed explicitly per step with strict MCP config, so the user
  source's MCP servers (chrome-devtools, screenpipe) and claude.ai connectors do not
  load into every step; the `tools` option does not remove MCP tools (spike Q4/Q5).
  A project's driver verifier adds the MCP servers it lists (for example
  chrome-devtools) for the driver session only.
- The user source also brings the user's skills, plugins, agents and SessionStart
  hooks (spike Q5: 83 slash commands with `user` against 56 without). Accepted for
  now under the 2026-11-28 decision; this is the first thing to drop if run metrics
  are noisy.
- The SDK's `maxTurns` and `maxBudgetUsd` both work on CLI-auth sessions and end the
  query with result subtypes `error_max_turns` and `error_max_budget_usd`. Both stop
  only after the turn that crosses the limit (`num_turns` reports limit + 1; the
  budget overshoots by one turn), so factory's wall-clock limit and its run-level
  budget check between steps remain the backstop.
- Model per role from config. The reviewer uses a different model from the
  implementer.
- Limits per step: turns, wall-clock minutes, and the run's remaining dollar budget.
  Factory aborts the query when a limit is crossed and moves the run to `blocked`.
- Recorded per session: session id, model, start/end, `num_turns`, `duration_ms`,
  `duration_api_ms`, `total_cost_usd`, exit subtype, and tokens from `modelUsage`
  (the top-level `usage` can be all zeros, as on a budget stop). With CLI
  authentication the cost is an API-equivalent estimate (`costBasis: "list"`).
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
project's fixed commands (test suite, lint, type check) are one input. The rest
comes from a **verification plan** the implementer writes before it starts
coding: how each acceptance criterion and DoD item will be shown, which edge
cases it expects, which nearby features to re-check, and what evidence each
check should produce. If the plan involves a material product, architecture or
workflow decision, the implementer asks the operator before coding (section 6,
operator questions). The plan is part of the implement step's summary, and
factory writes it into the task's Implementation Plan field. The verify step
works through it; the reviewer judges the result against it, checks the
standing rules (4) against the diff, and says what the plan missed.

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

### 8.3 Mechanisms (initial design)

Each project lists verifiers in `factory.yml` and they run in order. Each verifier
produces items with status `pass | fail | blocked`, a note, and artifact paths.

- `commands`: shell commands run in the worktree. Captures exit code, duration and
  output (bounded, written to files). One item per command.
- `driver`: a verification session the project defines (decision 2026-11-28),
  because how behaviour is proven differs by project: a webapp in a browser, a
  desktop app in a VM, a CLI in a terminal. The project's config gives its
  instructions (usually a pointer to its verification skill), tools and MCP
  servers, and optionally a dev server command that factory starts first. The
  driver works through the verification plan and cites an artifact (screenshot,
  recording, transcript) for each result; a result without one is `fail`.

A project-owned pipeline such as vsagent's `pnpm verify-cloud` (E2B desktop VM)
runs either as a `commands` entry or from the project's driver instructions;
there is no separate verifier kind for it (decision 2026-11-28).

Before and after comparisons against base are deferred.

A project-local verification skill, as produced by the user's
`create-verification-skill` skill (`.claude/skills/verify-<app>/`), is optional
but strongly recommended when onboarding a project. Factory does not parse it;
sessions read it like any other skill. It documents how to launch, check and drive
the real app and capture evidence, plus a feature map that helps pick nearby
features to re-check. Its proof standards apply to factory's evidence: exercise
the real user path, capture the action and the resulting state, verify side
effects, and keep evidence after cleanup.

The evidence for a run lives at `~/.factory/runs/<run-id>/evidence/`: the
driver's markdown write-up, the artifacts it cites, and the command results
factory captured itself. The only structured part is a pass or fail per
acceptance criterion and DoD item, each linked to its artifacts, which the review
page arranges evidence by and which factory uses to check them in the task on
Approve. Git sha and cost come from the run and its steps (decision 2026-11-28).
A summary goes into the task's Implementation Notes, with links to the run's page
in the factory web app; notes never contain absolute or home paths. Factory does
not copy artifacts into the branch. A project that wants evidence committed, as
vsagent does under `docs/verify-evidence/<task-id>/`, has its agents do it as one
of its repo rules.

## 9. Web app

Served by factoryd on 127.0.0.1. Live updates over server-sent events. Every API
request carries a token from `factoryd.json`, and Host and Origin headers are
checked, so other pages open in the browser cannot trigger a merge.

- **Board** (the landing page): projects, their factory-relevant tasks, run
  state per task, warnings (invalid config, watcher down, auto_commit on). Runs
  waiting on the human (ready for review, an agent question, blocked) are
  highlighted, and an agent question can be answered inline from the board.
- **Runs**: active and recent runs with current step, elapsed time and cost.
- **Review page** (one per run): a single scrolling page in the order section 8.2
  describes: what changed from the user's point of view; unrequested changes;
  evidence per acceptance criterion and DoD item; deviations and open questions
  from the agent; the reviewer's review; the diff against base, file by file, in
  the app. Screenshots and recordings show inline next to the criterion they
  prove, and open full size in a viewer. An open agent question, with a reply
  box, sits at the top. Task description, step timeline (session ids, model,
  duration, cost) and decision history follow below. Actions: Approve (merge),
  Send back (comment, starts a fix round), Abort.
- No notifications outside the app for now (decisions in this section: user,
  2026-11-28).
- **Metrics**: per-step and per-run time and cost, grouped by factory version and
  project (section 10).

## 10. Metrics

Each step row stores: run, role, model, factory version (git sha of factory),
started/ended, wall-clock, turns, tokens by kind, cost, outcome. Run-level derived
values: total cost and time, automatic fix rounds, human send-backs, time spent
waiting for the human, outcome (merged, aborted, blocked). Exported as JSONL from
the CLI for offline analysis. Budgets per run are enforced from the same numbers.

## 11. Package layout

pnpm workspace, TypeScript, vitest.

- `packages/core`: config, backlog adapter, git/worktrees, store, engine, runner
  interface and SDK runner, verifiers, evidence writer. No HTTP.
- `packages/daemon`: factoryd entry, process lifecycle, HTTP API and SSE, CLI.
- `packages/web`: React + Vite single-page app, built into static files that
  factoryd serves.

## 12. Open questions

1. Concurrency limits: global and per project (user: to be decided).
2. Resolved 2026-11-28: `auto_commit: true` is allowed with a warning.
3. A link from the web app into vsagent for a session (does vsagent register a URI
   handler?).
4. vsagent's PR-based workflow: whether the review record should mirror to GitHub
   PRs for that project later.
5. Resolved 2026-11-28: merge in a temporary worktree of base, fast-forward the
   main checkout only when clean and on base; the main checkout stays on main.
6. Resolved 2026-11-28 for now: setting sources `project` and `user`.
7. Adding `factory.yml` to a managed repo is a change to that repo and needs the
   user's approval per project.
