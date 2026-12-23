# factory

factory watches [Backlog.md](https://github.com/MrLesk/Backlog.md) projects and drives Claude Code sessions through plan, implement, verify, review and evidence for each task you assign to it. Each run works in its own git worktree, never in your checkout, and waits for your approval before anything is merged.

![The factory board: a Needs you strip at the top lists runs waiting for the operator, and below it one column per Backlog.md status holds the task cards with their run state.](docs/images/board.png)

The board. Runs that wait for you appear in the Needs you strip at the top.

A run goes like this:

1. You assign a task to `@factory` and put it in the project's ready status. factory starts a run and a Claude Code session writes a plan.
2. The run waits in **Plan ready for you**. You read the plan and approve it, or send it back with a comment.
3. After approval, factory moves the task to the active status and works in the run's worktree: implement, verify, review (by a different model), then an evidence page that shows what was checked and what was found.
4. The run waits in **Ready for review**. You read the evidence and approve the result, send it back, or abort.
5. On approval factory merges the run's branch into your base branch and moves the task to done.

You approve in the web app, or with `factory approve <run-id>`. A plan can also be approved by moving the task to the active status yourself.

```mermaid
flowchart TD
    A["Task assigned to @factory, in the ready status"] --> B["Plan"]
    B --> C{"You approve the plan"}
    C -- "send back with a comment" --> B
    C -- approve --> D["Implement"]
    D --> E["Verify"]
    E --> F["Review (by a different model)"]
    F --> G["Evidence"]
    G --> H{"You approve the result"}
    H -- "send back with a comment" --> D
    H -- approve --> I["Merge into the base branch, task Done"]
    C -- abort --> X["Run ends"]
    H -- abort --> X
```

factory is one background process (`factoryd`), a `factory` command, and a web app that factoryd serves on `http://127.0.0.1:<port>`. Its state (database, run worktrees, logs, evidence) lives in a folder of its own, `FACTORY_HOME`, and does not touch your project except for the git branches and worktrees it creates and the task updates it makes.

```mermaid
flowchart LR
    P["Your Backlog.md project (git repository and tasks)"]
    subgraph D["factoryd"]
        W["watcher"]
        E["engine"]
        A["web app on 127.0.0.1"]
    end
    S["Claude Code sessions in per-run git worktrees"]
    H["FACTORY_HOME (state.db, logs, runs/evidence, worktrees)"]
    C["factory command"]
    B["browser"]
    P <--> W
    W --> E
    E --> S
    E --> H
    C --> D
    B --> A
```

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 25.2.1 is what factory is developed and tested on | factory uses the built-in `node:sqlite`, so use a recent Node release. Older releases have not been tried. |
| pnpm | 10.17.1 | Pinned in `package.json`; the easiest way to get it is `corepack enable`. |
| Backlog.md CLI | 1.57.4 (the `backlog.md` package on npm) | `npm install -g backlog.md`. Needs to be on the `PATH` of the shell that starts factoryd. |
| Claude Code | a current release, logged in | Install it and run `claude` once to log in. factory's sessions use that login. They do not use `ANTHROPIC_API_KEY`: factory removes it from the environment of every session, so usage is billed to your Claude Code account. |
| git | with worktree support (2.5 or later) | factory creates a worktree and a branch per run. |

Runs spend real money or plan usage. Each run is capped by `budgets.perRunUsd` in `factory.yml`, which defaults to 10 dollars. The quick start below sets a lower cap.

## Install and build

```bash
git clone <repo-url> factory
cd factory
corepack enable
pnpm install
pnpm build
```

Then make the `factory` command available. From the repository root:

```bash
pnpm setup                          # once; adds pnpm's global bin directory to PATH
# open a new shell, then:
pnpm link --global ./packages/daemon
factory help
```

If you would rather not link anything, run the same CLI directly with `node packages/daemon/dist/cli.js <command>` (for example from a shell alias). Rebuild with `pnpm build` after you pull changes.

## Quick start

This takes one small task from assignment to merge in a throwaway project. Expect it to cost well under a dollar with the models below.

### 1. Pick a home for factory's state

```bash
export FACTORY_HOME="$HOME/factory-demo-home"
```

`FACTORY_HOME` defaults to `~/.factory` when unset. Keep this variable set in every shell where you run `factory` commands.

### 2. Create the demo project

The project is a git repository on `main` with at least one commit, a Backlog.md setup whose statuses include the four factory uses, and a `factory.yml`.

```bash
export DEMO="$HOME/factory-demo"
mkdir -p "$DEMO" && cd "$DEMO"
git init -b main
echo "# factory demo" > README.md
git add -A && git commit -m "init"

backlog init factory-demo --defaults --integration-mode none
sed -i.bak -E 's/^statuses:.*/statuses: ["To Do", "Up Next", "In Progress", "Pending Review", "Done"]/' backlog/config.yml
rm backlog/config.yml.bak

cat > factory.yml <<'YML'
statusMap:
  ready: "Up Next"
  active: "In Progress"
  review: "Pending Review"
  done: "Done"
models:
  implement: claude-haiku-4-5
  review: sonnet
budgets:
  perRunUsd: 0.5
YML

cat > CLAUDE.md <<'MD'
# factory demo

This repository has no app, no server and no tests. Tasks create plain files in the repository root.

To verify a task, run these in the task's worktree and keep the output as evidence:

- `ls` to confirm the expected file exists.
- `cat <file>` to confirm its contents.
- `git diff main...HEAD` to confirm the branch changes only what the task asked for.
MD

git add -A && git commit -m "add backlog, factory.yml and CLAUDE.md"
```

`statusMap` is the one required setting. It names the status for each role:

- `ready`: the task is queued for factory.
- `active`: a run is working on it.
- `review`: a run is waiting for you.
- `done`: finished.

`models.review` must differ from `models.implement`. Other settings have defaults; see the [configuration reference](docs/configuration.md).

The verify step needs to know how to check the work in your repository. factory blocks the run at verify when the project has none of: a non-empty `CLAUDE.md` or `AGENTS.md`, a skill under `.claude/skills/<name>/SKILL.md`, or `verify.app.instructions` in `factory.yml`. The `CLAUDE.md` above is that guidance for the demo.

### 3. Register the project and start factory

```bash
factory projects add "$DEMO"
factory start --detach
factory open
```

`factory projects add` writes the project into `$FACTORY_HOME/config.yml`. `factory start --detach` runs factoryd in the background and returns once it answers. `factory open` opens the web app in your browser, signed in; `factory open --print` prints the URL instead. The board has one column per status.

The web app listens on port 4747 unless `webPort` is set in `$FACTORY_HOME/config.yml`. A second `factory start` for the same `FACTORY_HOME` is refused ("factoryd is already running"). If the port is taken by another program, `factory start` exits with `listen EADDRINUSE`; add a line such as `webPort: 4800` to `$FACTORY_HOME/config.yml` and start again.

A project that has no `factory.yml`, no Backlog.md configuration or an invalid one is listed but disabled: factoryd starts without it and logs `project disabled` with the reason in `$FACTORY_HOME/logs/factoryd.log`.

### 4. Assign a task to factory

```bash
cd "$DEMO"
backlog task create "Add a greeting file" \
  -d "Create hello.txt at the repository root containing the single line: hello from factory" \
  --ac "hello.txt exists and contains exactly the line: hello from factory" \
  -s "Up Next" -a @factory
```

A task starts a run when it is assigned to `@factory` and is in the ready status. The card appears in the Up Next column with a run chip.

### 5. Approve the plan

When the run reaches **Plan ready for you**, the card shows up in the Needs you strip of the board. Open the task page, read the plan and press **Approve specification**. The run id is shown on the task page and in the Runs view; a fresh `FACTORY_HOME` numbers its first run 1. The command line does the same:

```bash
factory approve 1
```

![The task page of a run in Plan ready for you: Approve plan, Send back and Abort buttons above the implementation plan, the verification plan and the proposed acceptance criteria.](docs/images/plan-review.png)

The task moves to In Progress and the run continues on its own through implement, verify, review and evidence.

### 6. Approve the result

When the run reaches **Ready for review**, the task is in Pending Review. The task page shows the evidence page and the diff.

![The evidence page of a finished run: a summary table of review verdicts, problems found, a walkthrough with links to logs, and a coverage table with the proof for each requirement.](docs/images/evidence-page.png)

Read them, then approve in the web app or run:

```bash
factory approve 1
```

The command waits for the merge and prints the merge commit. Afterwards the project's `main` branch has the new file and the task is Done:

```bash
cd "$DEMO"
git log --oneline -5
backlog task list --plain
```

### 7. Stop factory

```bash
factory stop
```

To clean up the demo, delete `$DEMO` and `$FACTORY_HOME`.

## Where things live

Under `FACTORY_HOME` (`~/.factory` unless set):

- `config.yml`: the global settings (projects, `webPort`, default models and budgets, concurrency limit).
- `state.db`: the run database.
- `factoryd.json`: the running factoryd's pid, port and API token, present only while factoryd runs. Treat it as a secret.
- `logs/`: factoryd's log files.
- `runs/<run-id>/evidence/`: the evidence page (`evidence.md`) and the files it links to.
- `worktrees/<project>/`: one git worktree per run, on a branch named `factory/<task-id>-r<n>`. The worktree and branch are removed after a merge.

The [troubleshooting page](docs/troubleshooting.md) says what to look at when something goes wrong.

In each project, factory's own settings are in `factory.yml` at the project root. The files it writes into the project are the merge commit, a commit that closes the task, and the task's Backlog.md file.

## Command reference

`factory help` prints the full list. The commands you use most:

| Command | What it does |
|---|---|
| `factory start [--detach]` | Runs factoryd in the foreground, or in the background with `--detach`. |
| `factory stop` | Stops the running factoryd. |
| `factory restart` | Waits for in-flight work, then restarts factoryd on the current build. |
| `factory open [--print]` | Opens the web app, or prints its URL. |
| `factory resolve-conflicts <run-id> [comment...]` | Starts a fix round for the conflict a refused merge hit. |
| `factory approve <run-id>` | Approves a plan or a finished run and waits for the merge. |
| `factory reply <run-id> <text...>` | Answers a question the agent asked. |
| `factory resume <task-id>` | Resumes a blocked run from the step that blocked it. |
| `factory projects add\|list\|remove <path>` | Edits the project list in `config.yml`. |
| `factory worktrees prune` | Removes worktrees of old aborted or blocked runs. |

## Documentation

Pages under `docs/`:

<!-- docs-index:start -->
- [Configuration reference](docs/configuration.md): every field of the global `config.yml` and each project's `factory.yml`, `FACTORY_HOME`, the Backlog.md status mapping and a complete example of each file.
- [How a task moves through factory](docs/workflow.md): one run from trigger to merge, operator questions, subtask feature branches, limits, and what factory will not do.
- [The factory command line](docs/cli.md): every `factory` command and option with its usage, what it does, exit codes, which commands need a running factoryd, and examples.
- [The web app](docs/web-app.md): signing in, the board, the task page, plan approval, answering a question, the evidence page and diff, approve and send back, the runs view, and Abort and Retry, with screenshots.
- [Refreshing the docs screenshots](docs/screenshots.md): one command regenerates `docs/images/` from recorded runs (contributors).
- [Troubleshooting](docs/troubleshooting.md): where logs, `factoryd.json`, the database and evidence live; stopping, starting and restarting factoryd; a stale factoryd, an unwatched project, a main checkout off base, a blocked run and a Claude Code login failure.
<!-- docs-index:end -->

## Development

```bash
pnpm build        # build every package
pnpm test         # run every package's tests
pnpm typecheck    # type-check every package
```

The repository has three packages: `packages/core` (the engine), `packages/daemon` (factoryd and the CLI) and `packages/web` (the web app). To try a change against a running factoryd without touching your own, use the verification skill in `.claude/skills/verify-factory`.
