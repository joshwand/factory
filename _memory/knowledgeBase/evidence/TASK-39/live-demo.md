# TASK-39 live demonstration

Two factoryd instances ran side by side against identical scratch projects, each with its own factory home:

| | build | factory home | port | projects |
|---|---|---|---|---|
| after | branch `factory/TASK-39-r1` at ca8344b | `/tmp/t39/home-after` | 4861 | `/tmp/t39/after-ok`, `/tmp/t39/after-bad` |
| before | main at ae88d14 | `/tmp/t39/home-before` | 4862 | `/tmp/t39/before-ok`, `/tmp/t39/before-bad` |

Both builds came from fresh detached worktrees (`pnpm install`, `pnpm -r build`). Started with `ASDF_NODEJS_VERSION=25.2.1` and `FACTORY_HOME` pointing at the scratch home. The user's own factoryd (port 4747) and `~/.factory` were not touched. Models: `claude-haiku-4-5` for every role. Each `-ok` project has one task, "Add slogan.txt", whose wording "is the operator's decision and is not written anywhere in this repo", so the agent asks the operator and the run reaches awaiting-human (same trick as TASK-33). Each `-bad` project has the same task plus a `worktree.setup` command in its `factory.yml` that fails on purpose: `echo setup-failing-on-purpose >&2; exit 3`. Tasks were moved from To Do to Up Next with `backlog task edit`, and factoryd picked them up. No code, task file or log line was edited or faked; the excerpts below are copied from `logs/factoryd.log` in each home.

Full logs: [after-factoryd.log.txt](after-factoryd.log.txt), [before-factoryd.log.txt](before-factoryd.log.txt). Database rows: [after-steps-table.txt](after-steps-table.txt), [before-steps-table.txt](before-steps-table.txt), [before-events-table.txt](before-events-table.txt).

## AC #1: run state changes and step start/end, queued to awaiting-human (shown)

Run 1 (project `after-ok`), after build. Every run state change and every step start and end has a line, and each carries `project`, `taskId` and `runId`:

```
INFO run state changed {"project":"after-ok","taskId":"TASK-1","runId":1,"from":"queued","to":"claimed"}
INFO step started {"project":"after-ok","taskId":"TASK-1","runId":1,"step":"claim","stepId":1,"state":"running"}
INFO step ended {"project":"after-ok","taskId":"TASK-1","runId":1,"step":"claim","stepId":1,"state":"done","elapsedMs":156}
INFO run state changed {"project":"after-ok","taskId":"TASK-1","runId":1,"from":"claimed","to":"worktree"}
INFO step started {... "step":"worktree","stepId":2 ...}
INFO step ended {... "step":"worktree","stepId":2,"state":"done","elapsedMs":87}
INFO run state changed {... "from":"worktree","to":"prepare"}
INFO step started {... "step":"prepare","stepId":3 ...}
INFO step ended {... "step":"prepare","stepId":3,"state":"done","elapsedMs":3}
INFO run state changed {... "from":"prepare","to":"implement"}
INFO step started {"project":"after-ok","taskId":"TASK-1","runId":1,"step":"implement","stepId":4,"state":"running"}
INFO step ended {"project":"after-ok","taskId":"TASK-1","runId":1,"step":"implement","stepId":4,"state":"asked","sessionId":"03a21d74-9239-4458-ae3f-a5f94b581f05","model":"claude-haiku-4-5","turns":7,"costUsd":0.0729262,"durationMs":22640,"elapsedMs":27641}
INFO run state changed {"project":"after-ok","taskId":"TASK-1","runId":1,"from":"implement","to":"awaiting-human"}
```

(`...` marks fields I shortened here; the full lines are in the log file.) The log file holds 11 run state change lines for this daemon's two runs.

I then ran `factory reply 1 "Less setup, more shipping."`. The resume is logged too, and the second implement step ends on the same session:

```
INFO run state changed {"project":"after-ok","taskId":"TASK-1","runId":1,"from":"awaiting-human","to":"implement"}
INFO step started {"project":"after-ok","taskId":"TASK-1","runId":1,"step":"implement","stepId":8,"state":"running"}
INFO step ended {"project":"after-ok","taskId":"TASK-1","runId":1,"step":"implement","stepId":8,"state":"done","sessionId":"03a21d74-9239-4458-ae3f-a5f94b581f05","model":"claude-haiku-4-5","turns":11,"costUsd":0.1194403,"durationMs":22365,"elapsedMs":23475}
INFO run state changed {"project":"after-ok","taskId":"TASK-1","runId":1,"from":"implement","to":"awaiting-human"}
```

## AC #1, agent fields checked against the database (shown)

The implement step end line has session ID, model, turns and cost. Compared with the `steps` row in `/tmp/t39/home-after/state.db` ([after-steps-table.txt](after-steps-table.txt)):

| field | log line (step 4) | steps row 4 | log line (step 8) | steps row 8 |
|---|---|---|---|---|
| state | asked | asked | done | done |
| sessionId / session_id | 03a21d74-9239-4458-ae3f-a5f94b581f05 | same | same | same |
| model | claude-haiku-4-5 | claude-haiku-4-5 | claude-haiku-4-5 | claude-haiku-4-5 |
| turns | 7 | 7 | 11 | 11 |
| costUsd / cost_usd | 0.0729262 | 0.0729262 | 0.1194403 | 0.1194403 |
| durationMs / duration_ms | 22640 | 22640 | 22365 | 22365 |

All values match. `elapsedMs` is wall-clock time for the whole step (27641 ms vs 22640 ms of session time); it has no column in the database.

Non-agent steps (claim, worktree, prepare) log no session ID, model, turns or cost, and their database rows have those columns empty.

Observation, not a TASK-39 defect: the second step's turns (11) and cost (0.1194) are larger than the first step's (7, 0.0729) on the same session. In TASK-33 the same pattern appeared (cost 0.0345 then 0.0552). That suggests the SDK reports figures that accumulate over the resumed session, so the log line's per-step turns and cost may not be per-step. The log faithfully repeats the database; the question belongs with TASK-49 (turn counting), and I did not investigate it.

Another observation: the step start line for an agent step carries no session ID, model or turns, as the implementer said, because they are not known yet. The end line has them.

## AC #2: blocked run and failed step at warn and error with the reason (shown)

Run 2 (project `after-bad`), whose setup command exits 3:

```
INFO step started {"project":"after-bad","taskId":"TASK-1","runId":2,"step":"prepare","stepId":7,"state":"running"}
ERROR step failed {"project":"after-bad","taskId":"TASK-1","runId":2,"step":"prepare","stepId":7,"state":"failed","elapsedMs":5,"error":"setup command \"echo setup-failing-on-purpose >&2; exit 3\" exited with code 3 (output: runs/2/prepare/01-setup.log under the factory home)"}
WARN run blocked {"project":"after-bad","taskId":"TASK-1","runId":2,"step":"prepare","reason":"setup command \"echo setup-failing-on-purpose >&2; exit 3\" exited with code 3 (output: runs/2/prepare/01-setup.log under the factory home)"}
INFO run state changed {"project":"after-bad","taskId":"TASK-1","runId":2,"from":"prepare","to":"blocked"}
```

The failed step is at ERROR with `error`; the blocked run is at WARN with `reason`; both carry project, task and run. The database `steps` row 7 has the same text in `error`. Small detail: the `run blocked` line has no `stepId` (only `step`), and the `step failed` line has no `reason` key (it uses `error`). This is not a failure of the criterion. Not exercised live: a block from an agent session failure (only covered by the unit test) and a step interrupted by shutdown.

## AC #3: a test covers the log lines for one run from queued to awaiting-human (shown)

The test "transition log > logs every state change and step start and end for a run from queued to awaiting-human" in `packages/core/src/engine/engine.test.ts` asserts the exact ordered list of 13 lines: claimed, then step start and end for claim, worktree, prepare and implement, each preceded by its state change, then awaiting-human. It also checks project, task and run on every line and session ID and model on the implement end line. That is the same sequence as the live run 1 log above. On ca8344b the 4 transition-log tests pass: [unit-tests-ca8344b.txt](unit-tests-ca8344b.txt).

## Before and after: main (ae88d14), same scenario

The same two projects and tasks ran to the same end states on main: run 1 awaiting-human (implement step `asked`, session 3f1b4b1b-cfe2-4a1f-aacd-1df9b5b160ee, 5 turns, $0.0341608), run 2 blocked at the failed prepare step. The entire daemon log for that period, see [before-factoryd.log.txt](before-factoryd.log.txt):

```
INFO projects synced {"watched":["/tmp/t39/before-ok","/tmp/t39/before-bad"],"disabled":0}
INFO factoryd started {"pid":28252,"version":"ae88d14","home":"/tmp/t39/home-before","port":4862,"orphansChecked":0}
INFO signal received ... shutdown lines ...
```

Nothing about either run reached the log, even the blocked run. The transitions exist only in the `events` table ([before-events-table.txt](before-events-table.txt)), for example `run.stateChanged {"runId":1,"from":"implement","to":"awaiting-human"}`. The after log has 0 matching lines on main and 11 `run state changed` lines on the TASK-39 build.

## Spend

About $0.23 by the database figures: before run $0.034, after run $0.073 for the first step and $0.119 for the second (counted as at most $0.19 if those figures are per step rather than cumulative). Both daemons were stopped with SIGTERM (`factoryd stopped` in each log). Throwaway worktrees remain under `/tmp/t39/after` and `/tmp/t39/before`.
