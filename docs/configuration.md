# Configuration reference

factory reads two files:

- `config.yml` in the factory home directory (`FACTORY_HOME`). It is per machine: which projects factory watches, the web port, global limits and default models and budgets.
- `factory.yml` at the root of each project. Commit it with the project, since the status names, verification commands and worktree setup belong to the repository, not to one machine.

Every field has a default except `statusMap` in `factory.yml`. Both files may be empty or missing keys; the defaults fill in.

## What a bad file does

- In `factory.yml`, the blocks `verify`, `verify.app`, `steps` (and the `mcp` blocks inside it) and `featureBranch` reject unknown keys, so a typo there is an error. Unknown keys elsewhere in the file, and in `config.yml`, are ignored without a message, so check spelling of those by eye.
- A project whose `factory.yml` or Backlog.md configuration is invalid is disabled. factoryd keeps running without it and logs `project disabled` with the file, field and reason in `$FACTORY_HOME/logs/factoryd.log`. Other projects are unaffected.
- If `config.yml` is invalid when factoryd starts, factoryd logs `config.yml is invalid` and starts with the built-in defaults (no projects, port 4747). If it becomes invalid while factoryd runs, factoryd ignores the edit and keeps the last good values. Fix the file and the next valid save takes effect.

## FACTORY_HOME

Set the `FACTORY_HOME` environment variable to choose where factory keeps its state. When it is unset, empty or only whitespace, factory uses `~/.factory`. The value is resolved to an absolute path.

On first use factory creates the directory and writes a default `config.yml` holding every default listed below. It never overwrites an existing `config.yml`.

The directory holds:

- `config.yml`: the global config.
- `state.db`: the SQLite store of tasks, runs and steps.
- `factoryd.json`: the running factoryd's pid, port and token.
- `logs/`: `factoryd.log` and other logs.
- `runs/`: per-run evidence and transcripts.
- `worktrees/`: one git worktree per run.

Use a separate `FACTORY_HOME` (the README quick start does) to try factory without touching your real setup. Keep the variable set in every shell where you run `factory` commands.

## Global config.yml

Edit the file by hand, or use `factory projects add|remove <path>` for the project list. A running factoryd picks up changes to `restartOnNewBuild`, `concurrencyLimit` and `projects` without a restart; `webPort` is read at start.

| Field | Type and constraints | Default | What it changes and when to set it |
| --- | --- | --- | --- |
| `projects` | List of non-empty path strings | `[]` | The project checkouts factory watches. Normally managed with `factory projects add`. |
| `webPort` | Integer, 1 to 65535 | `4747` | Port of the web app and API on 127.0.0.1. Set it when 4747 is taken or you run several factoryd instances with different homes. Read at startup. |
| `concurrencyLimit` | Positive integer | `3` | Most runs in flight across all projects. Lower it to limit parallel spend or machine load; raise it if you watch many projects. Each project is also capped by its own `concurrencyLimit`. |
| `restartOnNewBuild` | Boolean | `true` | Whether factoryd restarts itself onto a newer build on disk once no step is running. Set `false` if you do not want it to restart while you rebuild factory. |
| `models.implement` | Non-empty string, a model name or alias | `sonnet` | Model for the implement and fix steps. Also the fallback for `verify` and `plan`. |
| `models.review` | Non-empty string | `opus` | Model for the review step. It must differ from `models.implement` (compared ignoring case and surrounding spaces), because the review is an adversarial read by a different model. A file that sets both equal is rejected. |
| `models.verify` | Non-empty string, optional | unset, so the implement model | Model for the verify step. Set it when verification needs a stronger or cheaper model than implementation. |
| `models.plan` | Non-empty string, optional | unset, so the implement model | Model for the plan step. |
| `budgets.perRunUsd` | Positive number | `10` | Dollar limit for one run across all its steps. When it is spent the run blocks; you can resume with a raised limit. |
| `budgets.perStepTurns` | Positive integer | `80` | Most agent turns in one step. |
| `budgets.perStepMinutes` | Positive number | `45` | Wall-clock limit for one step. |

## Project factory.yml

The file lives at the project root. A project also needs Backlog.md set up (see the next section) and, for the verify step to run, repository guidance: a non-empty `CLAUDE.md` or `AGENTS.md`, a skill under `.claude/skills/<name>/SKILL.md`, or `verify.app.instructions`. Without any of them the run blocks at verify.

| Field | Type and constraints | Default | What it changes and when to set it |
| --- | --- | --- | --- |
| `statusMap.ready` | Non-empty string | required | Backlog status that means the task is queued for factory. |
| `statusMap.active` | Non-empty string | required | Status factory moves a task to while a run works on it. |
| `statusMap.review` | Non-empty string | required | Status where a run waits for your approval. |
| `statusMap.done` | Non-empty string | required | Status after the run merges. |
| `trigger.assignee` | Non-empty string | `@factory` | Assignee that marks a task for factory. Change it to share one Backlog between several automations. |
| `trigger.status` | One of `ready`, `active`, `review`, `done` | `ready` | Role whose status, together with the assignee, starts a run. |
| `baseBranch` | Non-empty string | `main` | Branch runs start from and merge into. |
| `featureBranch.optOutLabel` | Non-empty string | `no-feature-branch` | A parent task with subtasks gets a feature branch its subtasks merge into. A parent carrying this label merges into the base branch instead. |
| `concurrencyLimit` | Positive integer | `1` | Most runs in flight in this project. Keep it at 1 unless tasks are independent enough to merge in any order. |
| `models.implement`, `models.review`, `models.verify`, `models.plan` | Same as the global fields | unset | A `models` block replaces the global one for this project. Inside it `implement` defaults to `sonnet` and `review` to `opus` and the same rule applies: `review` must differ from `implement`. |
| `budgets.perRunUsd`, `budgets.perStepTurns`, `budgets.perStepMinutes` | Same as the global fields | unset | Each field you set overrides the global value; fields you leave out use the global one. |
| `review.maxFixRounds` | Integer, 0 or more | `2` | How many automatic fix rounds follow a blocking review. `0` turns automatic fix rounds off, and the run goes straight to evidence with the review still blocking. |
| `worktree.copyFiles` | List of strings | `[]` | Files copied from the main checkout into each run worktree, for example `.env`. A path that does not exist or leaves the checkout blocks the run. |
| `worktree.setup` | List of shell commands | `[]` | Commands run in the new worktree before the agent starts, for example installing dependencies. |
| `worktree.envAllow` | List of variable names | `[]` | Environment variables passed through to agent sessions and to setup and check commands. Everything else is withheld. |
| `verify.tests` | Non-empty string, optional | unset | A command the verify agent reruns as a backstop; its exit code and transcript go into the verify report. |
| `verify.app.start` | Non-empty string, optional | unset | Command that starts the app for verification. `{port}` is replaced with a free port allocated for the run. Leave it out if the app is already reachable at `url`. |
| `verify.app.url` | Non-empty string, required when `app` is given | none | Where the agent reaches the app. `{port}` is allowed only when `start` is set. |
| `verify.app.instructions` | Non-empty string, optional | unset | How to exercise the app, or which skill to use. Counts as repository guidance. |
| `verify.liveCheckUsd` | Positive number | `2` | Dollars you approve in advance, per run, for live checks that spend money outside the step's own session. The plan and verify prompts state it. |
| `steps.implement.mcp.allow`, `steps.verify.mcp.allow` | List of server names | `[]` | MCP servers, found by name in the project's `.mcp.json` and your `~/.claude.json`, that the step may use. `*` allows every discovered server. With nothing set a step gets only factory's own server. |
| `steps.implement.mcp.deny`, `steps.verify.mcp.deny` | List of server names | `[]` | Names removed from the allowed set. |

Verify rules the schema enforces:

- `verify` must be a mapping. The old list of verifier steps is rejected with a message saying so.
- `verify.app.mcp` is rejected; list servers under `steps.verify.mcp.allow` instead.
- `verify.app.url` is required whenever `verify.app` is present.
- `{port}` in `verify.app.url` is an error unless `verify.app.start` is set.

## Backlog.md status mapping

factory drives the task through four roles, and `statusMap` says which of your Backlog statuses plays each one:

- `ready`: queued for factory (the README demo uses `Up Next`; a stock Backlog board often uses `To Do`).
- `active`: a run is working on it (`In Progress`).
- `review`: a run is waiting for you (`Pending Review`).
- `done`: finished (`Done`).

Each name must appear exactly in the `statuses` list of the project's Backlog.md config. factory looks for that config at `backlog.config.yml`, `backlog/config.yml` and `.backlog/config.yml`, in that order, and if the file sets `backlog_directory` it reads `<backlog_directory>/config.yml`. If your board lacks a status such as `Pending Review`, add it to `statuses` first.

A name Backlog does not list produces an error `status-not-in-backlog`, naming the field (for example `statusMap.review`), the missing name and the statuses it found. The project is disabled until you fix either file. A missing or status-less Backlog config gives `backlog-config-missing` or `backlog-statuses-missing` and the same result.

A run starts when a task's status is the one mapped to `trigger.status` (by default the `ready` role) and its assignee is `trigger.assignee` (by default `@factory`).

## Complete config.yml example

Every field set. The values other than the paths are the defaults, apart from the model and budget overrides that show the optional fields.

```yaml
projects:
  - /Users/me/work/my-app
webPort: 4747
concurrencyLimit: 3
restartOnNewBuild: true
models:
  implement: sonnet
  review: opus
  verify: sonnet
  plan: opus
budgets:
  perRunUsd: 10
  perStepTurns: 80
  perStepMinutes: 45
```

## Complete factory.yml example

Every field set, using the statuses from the README demo.

```yaml
statusMap:
  ready: "Up Next"
  active: "In Progress"
  review: "Pending Review"
  done: "Done"
trigger:
  assignee: "@factory"
  status: ready
baseBranch: main
featureBranch:
  optOutLabel: no-feature-branch
concurrencyLimit: 1
models:
  implement: sonnet
  review: opus
  verify: sonnet
  plan: opus
budgets:
  perRunUsd: 10
  perStepTurns: 80
  perStepMinutes: 45
review:
  maxFixRounds: 2
worktree:
  copyFiles:
    - .env
  setup:
    - npm ci
  envAllow:
    - HF_TOKEN
verify:
  tests: npm test
  app:
    start: npm run dev -- --port {port}
    url: http://127.0.0.1:{port}
    instructions: Use the verify skill.
  liveCheckUsd: 2
steps:
  implement:
    mcp:
      allow: []
      deny: []
  verify:
    mcp:
      allow:
        - "*"
      deny:
        - chrome-devtools
```
