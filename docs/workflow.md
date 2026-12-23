# How a task moves through factory

This page follows one task from the moment you hand it to factory until it is merged, and says what you have to do at each wait. It also covers questions from agents, subtasks, the limits on a run, and what factory will not touch. It describes what the code does today. For the reasoning behind the design, see [the design document](../_memory/knowledgeBase/designs/factory-design.md), sections 4, 5, 6 and 8.

Words used on this page:

- A **run** is one attempt by factory to deliver a task. A task can have several runs. Sending work back continues the same run.
- The **base branch** is the branch factory merges finished work into (`main` unless `baseBranch` in `factory.yml` says otherwise).
- The **ready**, **active**, **review** and **done** statuses are the four Backlog statuses that your project's `statusMap` in `factory.yml` names. The examples below use "In Progress" for active and "Pending Review" for review.

## Overview

One run goes through these steps in order:

1. Trigger: the task is assigned to `@factory` and sits in the ready status.
2. Worktree and prepare: factory creates a separate git worktree and branch for the run and sets it up.
3. Plan: a read-only agent writes an implementation plan and a verification plan. The run then waits for you.
4. Plan approval: you approve the plan (or send it back, or abort).
5. Claim: factory moves the task to the active status.
6. Implement: an agent does the work in the worktree.
7. Verify: another agent checks the result against the acceptance criteria and drives the real app or CLI where it can.
8. Review: a different model reads the diff and the verify report.
9. Fix rounds: if verify or review finds problems, the implementing agent fixes them. This repeats up to a limit.
10. Evidence: factory assembles the evidence page and moves the task to the review status. The run waits for you.
11. Approve and merge: you approve, and factory merges the run branch into the base branch, closes the task and removes the worktree. Or you send it back with a comment, and another round starts.

Two things can interrupt this: an agent can ask you a question, and a run can become blocked.

Source: `RunEngine.process` and `RunEngine.runRound` in [engine.ts](../packages/core/src/engine/engine.ts), `RUN_STATE` and `STEP_ROLE` in [constants.ts](../packages/core/src/engine/constants.ts).

## Handing a task over

Factory starts a run for a task when all of these are true:

- The task has the trigger assignee. The default is `@factory`; `trigger.assignee` in `factory.yml` changes it.
- The task is in the trigger status. The default is the ready status; `trigger.status` changes it.
- The task has no open run.
- Every task it depends on is in the done status. Until then the task waits, and the web app shows why ("Waiting for dependencies to reach ...").
- The main checkout of the project is on the base branch. While it is on another branch no new run starts, and the web app shows a warning on the project.
- The task is new to factory, or it newly entered the ready status, or it was waiting on one of the conditions above when it entered ready.

The last condition matters after a run ends. A task that is merely still in the ready status after an abort or a block starts no new run. Move it out of ready and back, or use Retry on a blocked run (see Blocked runs).

A task in the active status with the trigger assignee but no run is not picked up. Factory shows a hold that says to move it to ready.

A parent task with open subtasks waits as well; see Subtasks and feature branches.

Source: `decideTrigger` and `HOLD_KINDS` in [trigger.ts](../packages/core/src/watcher/trigger.ts), the trigger block of `projectConfigSchema` in [schema.ts](../packages/core/src/config/schema.ts).

## Plan and plan approval

Before anything is implemented, factory makes a plan. The run first gets its worktree, then a plan agent (read-only: it can read, grep and glob, nothing else) writes:

- an implementation plan,
- a verification plan with scenarios and the method for each acceptance criterion,
- the files and folders the implementer should read first (the context paths),
- a verdict on any plan already on the task (none, sufficient, insufficient),
- proposed changes to the acceptance criteria, if any.

The plan agent can ask you questions (see Operator questions). When the plan is done, the run waits in the state `awaiting-plan`. The board and task page show **Plan ready for you** and the card appears in the "Needs you" strip. The task stays in the ready status and is not yet claimed. Context paths that do not exist in the worktree are listed in the approval comment; they do not block approval.

You have these choices:

- **Approve specification** in the web app (it asks you to confirm), or `factory approve <run-id>` on the command line. The run then claims the task and starts implementing.
- **Move the task to the active status by hand** in Backlog (for example drag it to In Progress, or edit it). Factory treats this as approval. This does not count when the task was already active when planning started, as can happen after a retry.
- **Send back** with a comment. The plan agent revises and returns a new version. The page shows each version and the comment that caused it.
- **Abort**. The run ends and the task stays in the ready status. Retry is not offered for a run that is waiting for plan approval, because nothing was claimed.

Approval is always yours: nothing approves a plan except you, the CLI on your behalf, or your move of the task. Changes to the acceptance criteria that the plan proposes are written to the task only when you approve, and they are checked against the task's current criteria first. If you edited the criteria in the meantime, your edits stay and a proposed change that no longer fits is dropped, with a comment on the task saying so.

Source: `RunEngine.plan`, `parkForPlanApproval`, `approvePlan`, `sendBack`, `writeApprovedCriteria` in [engine.ts](../packages/core/src/engine/engine.ts); `PLAN_TOOLS` in [constants.ts](../packages/core/src/engine/constants.ts) and the plan output schema in [plan.ts](../packages/core/src/engine/plan.ts); `runsApprovedByHand` in [evaluate.ts](../packages/core/src/watcher/evaluate.ts); [PlanReview.tsx](../packages/web/src/components/PlanReview.tsx); [approve.ts](../packages/daemon/src/approve.ts); the `approve-plan` and `send-back` routes in [api-routes.ts](../packages/daemon/src/http/api-routes.ts).

## After approval

### Claim and worktree

Factory sets the task to the active status and comments on it with the run number. The run works on its own branch, `factory/<task id>-r<run number>` (for example `factory/TASK-12-r1`), in its own worktree under the factory home (`worktrees/<project>/<task id>-r<run number>`). Factory never switches the branch of your main checkout to do this.

When the worktree is created, factory prepares it: it copies the files listed in `worktree.copyFiles` from your main checkout, then runs each `worktree.setup` command. A failing setup command blocks the run. Agents and setup commands see only an allowlist of environment variables (`PATH`, `HOME`, `USER`, `SHELL`, `TMPDIR`, `LANG`, `TERM` and the asdf ones, plus whatever `worktree.envAllow` adds). `ANTHROPIC_API_KEY` is never passed.

Plan approval can come long after the plan was made, so before the first implement step factory merges the current tip of the target branch into the run branch (the base-sync step). A conflict there blocks the run.

### Implement

The implementing agent works from the approved plan and the task. It commits on the run branch. It can ask you questions.

### Sync, verify

Before every verify, factory merges the target branch into the run branch again. If the merge conflicts, a fix round resolves it. Conflict rounds do not count against the fix round limit.

Verify is a separate agent. It checks each acceptance criterion and definition-of-done item against the real behaviour: it runs the project's tests again (`verify.tests` in `factory.yml`, when set), drives the app as described by `verify.app` or by a verification skill or the project's `CLAUDE.md` or `AGENTS.md`, and writes a report. If the repository gives verify no way to drive the app, the run blocks with a message that says what to add. Verify may write only into the run's evidence folder; factory compares the worktree before and after and blocks the run if verify changed it.

If the test rerun fails, a small agent reruns just the failing tests on the base commit. Tests that also fail on base are marked "already failing on base" and do not start a fix round.

`verify.liveCheckUsd` (default 2 dollars) is the amount you pre-approve per run for live checks that cost money outside the step's own budget, such as agent runs inside a scratch copy of the app. It is an instruction in the prompt, not a meter: the agent keeps its own total and must ask you before a check that would go over.

### Review and fix rounds

Review is done by the model set in `models.review` (default `opus`), which must differ from `models.implement` (default `sonnet`). Factory refuses a configuration where they are the same. The reviewer can only read, and has no way to ask you questions. It writes a list of problems, a verdict on whether anything blocks the merge, and a summary.

When verify finds new failing tests or review blocks the merge, factory resumes the implementing agent's session for a fix round, then syncs, verifies and reviews again. Automatic fix rounds are limited by `review.maxFixRounds` (default 2; 0 turns them off). Only rounds started by verify or review count. Conflict rounds do not, and neither do rounds you start by sending work back, which are not capped.

If the limit is reached and review still blocks, factory does not block the run. It goes on to the evidence step, and the evidence page says the review still blocks merging. You can still approve, send back, or abort.

### Evidence

The evidence step involves no agent. It collects the git log, diffstat and prepare logs, records a result for each acceptance criterion and check, writes `evidence.md`, adds a short summary and a link to the run page to the task notes, moves the task to the review status, and parks the run as `awaiting-human`. The web app shows **Ready for your review** and lists the run in the "Needs you" strip.

The evidence page has a scorecard (correctness, completeness, verification, compliance, agent decisions), the problems found (grouped as wrong or missing, incomplete, and unobserved or weakly checked), a "Check after merge" list for things nobody could check before the merge, the decisions the agent made, a walkthrough, coverage per criterion, and a collapsed section with the verify and review write-ups, cost and files. The run page also shows the diff.

Source: `RunEngine.process` (claim, base-sync), `baseSync`, `sync`, `verify`, `review`, `fix`, `startAutomaticFixRound`, `runEvidence` in [engine.ts](../packages/core/src/engine/engine.ts); `runWorktreePath` and `runBranchName` in [worktrees.ts](../packages/core/src/git/worktrees.ts); `prepareWorktree` in [prepare.ts](../packages/core/src/engine/prepare.ts); `buildChildEnv` in [env.ts](../packages/core/src/runner/env.ts); `mergeBaseIntoBranch` in [sync.ts](../packages/core/src/git/sync.ts); `liveCheckSpendInstruction` in [prompt.ts](../packages/core/src/engine/prompt.ts); [review.ts](../packages/core/src/engine/review.ts); `renderEvidenceMarkdown` in [evidence.ts](../packages/core/src/engine/evidence.ts); `review.maxFixRounds` and `verify` in [schema.ts](../packages/core/src/config/schema.ts).

## Approve and merge, or send back

When the run is ready for review, read the evidence page and the diff, then choose:

- **Approve** (web: Approve, then Confirm approve; CLI: `factory approve <run-id>`). The run moves to `merging`. The CLI waits for the merge and prints the merge commit (default wait 2 hours; `--no-wait` returns at once, `--wait-timeout 30m` changes the wait).
- **Send back** with a comment ("What should change?"). The run starts a fix round with your comment as the instruction, then runs sync, verify, review and evidence again. You can do this as many times as you like.
- **Abort**. The run ends.

Approve and send back are refused while an agent question is still waiting for your reply.

The merge works like this. Factory builds a merge commit (`git merge --no-ff`, message `Merge <task>: <title>`) in a temporary worktree, so your main checkout is not touched while it is built. If the target branch moved since the run branch last took it in (the sync before verify) and `verify.tests` is set, factory runs the project's setup and tests on the merged result first; the target advances only if they pass. If it did not move, no tests run, and the task comment says "merge-time tests: not run". For the base branch the main checkout is then fast-forwarded to the merge commit.

If anything stops the merge, the run returns to `awaiting-human` with a reason and you can approve again later. For the first reason, a conflict with the target branch, you can instead press **Resolve merge conflicts** in the web app or run `factory resolve-conflicts <run-id> [comment...]` (route `POST /api/runs/:id/resolve-conflicts`). Factory merges the target branch into the run branch, the implementing agent resolves the conflict markers with your optional comment as guidance, and the run goes through sync, verify and review again. These rounds do not count against `review.maxFixRounds`. If the fresh merge is clean, factory keeps it and starts a verify round. The reasons are: the merge conflicts with the target branch, the tests failed on the merged result, the main checkout is not on the base branch, local edits in the main checkout conflict with the merge, the run worktree has uncommitted changes to tracked files, the target feature branch is checked out in a worktree, or the merge hit an error.

After a successful merge, factory closes the task: it ticks the acceptance criteria and definition-of-done items whose evidence passed, writes a final summary, comments with the merge commit, sets the status to done, creates a follow-up task for each "Check after merge" line, commits the task file changes as `Close <task>` on the base branch, removes the run worktree and deletes the run branch. A problem during close-out does not undo the merge; it is recorded in the run's outcome.

Source: `RunEngine.approveRun`, `sendBack`, `closeTask` in [engine.ts](../packages/core/src/engine/engine.ts); `mergeRun` in [worktrees.ts](../packages/core/src/git/worktrees.ts); `MERGE_REFUSAL` in [constants.ts](../packages/core/src/engine/constants.ts); [ApproveActions.tsx](../packages/web/src/components/ApproveActions.tsx); [ReviewActions.tsx](../packages/web/src/components/ReviewActions.tsx); [approve.ts](../packages/daemon/src/approve.ts).

## Blocked runs

A run becomes **Blocked** when a step cannot finish: a setup command fails, a merge conflict is left unresolved, verify has no way to drive the app, the review model equals the implement model, a budget or time limit is reached, an agent step is interrupted 3 times, or an agent's changes under the backlog folder cannot be reverted. The task gets a comment `blocked: <step>` with the reason, the board shows the reason, and the run appears in the "Needs you" strip.

Your choices, on the task page:

- **Abort** ends the run.
- **Retry** aborts the run and queues a fresh one for the task.
- **Resume** continues the same run, in the same worktree, from the step that blocked. A resumed agent step reuses its Claude session and is told what stopped it. The optional fields raise the limits for the resumed step only: Turns, Minutes, and "Add to run budget (USD)". The CLI form is `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]`.

A run blocked at the plan or base-sync step cannot be resumed; use Abort or Retry. There is no `abort` or `retry` command on the CLI; use the web app or the API.

Source: `block`, `abortRun`, `retryRun`, `resumeRun` in [engine.ts](../packages/core/src/engine/engine.ts), `RESUME_STATE_FOR_ROLE` in [constants.ts](../packages/core/src/engine/constants.ts); [BlockedActions.tsx](../packages/web/src/components/BlockedActions.tsx); [resume.ts](../packages/daemon/src/resume.ts); the `abort`, `retry` and `resume` routes in [api-routes.ts](../packages/daemon/src/http/api-routes.ts).

## Operator questions

An agent that hits a decision it should not make alone calls its `ask_operator` tool with its question and ends its turn. The plan, implement, fix and verify agents have this tool. The reviewer does not.

When that happens the step ends as "asked" and the run moves to `awaiting-human`. You see the question in these places:

- On the task page, in a box titled "Question from the agent" (or "Questions from the agent"), with a reply form.
- In the "Needs you" strip on the board, with the same reply form inline. The chip reads **Question for you**.
- As a comment on the task in Backlog (`executor: factory`, `run: <id>`, `question: ...`).
- In the run's API data (`openQuestions` on `GET /api/runs/:id`).

To reply:

- In the web app, type into "Your reply" and press Send (or Ctrl+Enter or Cmd+Enter).
- On the command line, `factory reply <run-id> <text...>`. The run id is factory's global run id, shown in the web app as "factory run ID". For a multi-line answer use `factory reply <run-id> -` and type the answer on stdin, ending with Ctrl-D.
- With the API, `POST /api/runs/<id>/reply` with the JSON body `{"text": "..."}`.

If the agent asked several questions in one step, one reply answers all of them. Factory records the reply as a task comment, puts the run back in the step that asked, and resumes the same agent session with your reply. You cannot approve or send back a run while a question is open. A reply to a run that is not waiting for one is refused (for example "run N has no open question").

Source: `createQuestionCollector` in [operator-question.ts](../packages/core/src/engine/operator-question.ts); `ASKABLE_STEP_ROLES` in [constants.ts](../packages/core/src/engine/constants.ts); `replyTarget` in [open-questions.ts](../packages/core/src/engine/open-questions.ts); `RunEngine.reply` and `commentQuestions` in [engine.ts](../packages/core/src/engine/engine.ts); [reply.ts](../packages/daemon/src/reply.ts); the `reply` route in [api-routes.ts](../packages/daemon/src/http/api-routes.ts); [NeedsYou.tsx](../packages/web/src/components/NeedsYou.tsx).

## Subtasks and feature branches

A subtask does not merge into the base branch. It merges into a branch named `feature/<parent task id>`, which factory creates from the base branch the first time a subtask needs it. The subtask's run branch starts from that feature branch, and the board card shows an "into feature/..." chip.

To keep a parent's subtasks on the base branch, put the opt-out label on the parent task. The default label is `no-feature-branch`; `featureBranch.optOutLabel` in `factory.yml` changes it. The match is exact and case-sensitive, and the label is read from the parent, not from the subtask.

The task files are different from the code. When a subtask is merged, factory still writes its Done status and close-out commit on the base branch, so the subtask shows as Done while its code exists only on the feature branch.

The parent's own run is the **feature merge run**:

- The parent waits in ready until every subtask is Done or archived. The web app shows "Waiting for subtasks to be ... or archived" with the open ones.
- It then starts like any other task, except that it has no plan and no implement step. It starts from the feature branch with the target branch merged in. A conflict starts a fix round.
- Verify and review check the combined diff against the parent's description and criteria, and see the list of subtasks.
- When you approve, factory merges into the base branch. If the feature branch tip is part of the merge, factory deletes the branch. If not, it keeps the branch and lists the commits that were not merged in a task comment.

Source: `resolveTargetBranch` and `featureBranchName` in [target-branch.ts](../packages/core/src/engine/target-branch.ts); `featureMergeLines` in [feature-merge.ts](../packages/core/src/engine/feature-merge.ts); the `subtasks-open` hold in [trigger.ts](../packages/core/src/watcher/trigger.ts); `finishFeatureBranch` in [worktrees.ts](../packages/core/src/git/worktrees.ts); `featureBranch` in [schema.ts](../packages/core/src/config/schema.ts).

## Limits and what factory will not do

### Concurrency

Factory runs several runs at once, within two limits. `concurrencyLimit` in the global `config.yml` caps runs in flight across all projects (default 3). `concurrencyLimit` in a project's `factory.yml` caps runs in one project (default 1). Runs waiting for you (plan approval, review, a question, blocked) do not use a slot. A run that has been queued shows as `queued (#N)`, where #N is its place in line.

Order within a project: a run that is merging goes first, then runs already in flight, then queued runs by task priority (high, medium, low, then none), then task ordinal, then run id.

### Budgets

The first three settings go under `budgets` in the global `config.yml`, and a project's `factory.yml` can override each of them. `verify.liveCheckUsd` and `review.maxFixRounds` are project settings: they are read only from `factory.yml`, and the global `config.yml` has no such keys.

| Setting | Default | Meaning |
| --- | --- | --- |
| `perRunUsd` | 10 | Spend across all agent steps of one run. Checked before each step, and each session is capped at what remains. |
| `perStepTurns` | 80 | Agent turns in one step. |
| `perStepMinutes` | 45 | Wall-clock minutes for one step. Also the timeout for merge-time setup and tests. |
| `verify.liveCheckUsd` | 2 | Pre-approved spend per run for live checks outside the budget above (a prompt instruction, see Verify). |
| `review.maxFixRounds` | 2 | Automatic fix rounds (see Review and fix rounds). |

At a budget, turn or time limit the step ends and the run becomes Blocked. Use Resume with higher limits to continue, or Abort.

### What factory will not do

- **Switch your main checkout's branch.** Runs work in separate worktrees. The main checkout is touched only to fast-forward the base branch at merge and to write task files. If it is not on the base branch, no new run starts, a merge is refused, and writes to the Backlog folder wait until you put it back (they are then applied in order). The web app shows a warning.
- **Write under `~/.claude`.** Factory's own code only reads `~/.claude.json` (to find MCP server definitions for steps whose `steps.<role>.mcp` setting allows them) and reads project skills under `.claude/skills`. For agents, a hook denies file-tool writes (Write, Edit, MultiEdit, NotebookEdit) to any path outside the run's worktree, which includes `~/.claude`. That hook does not see files an agent writes through a shell command, so it is an early warning and not a sandbox.
- **Let agents edit task files.** The same hook denies file-tool edits under the Backlog folder, every step prompt tells the agent that factory owns the task, and after each implement, fix and verify step factory compares the Backlog folder with the base. Any change is reverted (with a revert commit if the agent had committed it), and the task gets a comment listing the paths. If the revert cannot clean everything, the run blocks. The plan and review agents have read-only tools (read, grep and glob), so they cannot edit files at all. Agents also cannot run `git push` through the shell, as far as the hook can tell; factory merges after you approve.
- **Change a project's configuration.** Factory only reads `factory.yml`. It does not write it. If the config is invalid the project is not run, and the web app shows the errors. If Backlog's `auto_commit` setting is on, factory shows a warning, because each task edit would then make a commit on whatever branch the main checkout is on; it does not turn the setting off. If an agent changes `factory.yml` in a run, that change reaches the base branch only through your approval of the merge.
- **Approve for you.** Plan approval and merge approval always come from you (or from your own command or by hand). A run never merges without an approve. If you move a task to the done status by hand while its run is waiting for plan approval or for your review, factory closes the run as done without merging it.

Source: `selectRunsToStart`, `orderRuns`, `queuePositions` in [scheduling.ts](../packages/core/src/engine/scheduling.ts); `DEFAULT_CONCURRENCY_LIMIT`, `DEFAULT_PROJECT_CONCURRENCY_LIMIT`, `budgetsSchema`, `DEFAULT_LIVE_CHECK_USD` in [schema.ts](../packages/core/src/config/schema.ts); `runAskableStep` and `failureReason` in [engine.ts](../packages/core/src/engine/engine.ts); `buildGuardHook` in [hook.ts](../packages/core/src/guard/hook.ts); `checkBacklogUntouched` in [backlog-check.ts](../packages/core/src/guard/backlog-check.ts); [notice.ts](../packages/core/src/guard/notice.ts); `discoverMcpServers` and `USER_CLAUDE_FILE` in [discovery.ts](../packages/core/src/mcp/discovery.ts); `WARNING_KINDS` and `HOLD_KINDS` in [trigger.ts](../packages/core/src/watcher/trigger.ts).

## Command line summary

| Command | What it does |
| --- | --- |
| `factory start [--detach]`, `stop`, `restart` | Run or stop factoryd. |
| `factory open [--print]` | Open the web app signed in. |
| `factory approve <run-id> [--no-wait] [--wait-timeout <duration>]` | Approve a plan (run awaiting plan) or a finished run (run awaiting review). |
| `factory reply <run-id> <text...>` or `factory reply <run-id> -` | Answer an agent's question. |
| `factory resolve-conflicts <run-id> [comment...]` or `factory resolve-conflicts <run-id> -` | Start a fix round for the conflict a refused merge hit. |
| `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]` | Resume a blocked run. |
| `factory projects add\|list\|remove <path>` | Manage the projects factory watches. |
| `factory worktrees prune [--max-age <duration>]` | Remove the worktree and branch of aborted or blocked runs that ended more than the duration ago (default 7d). A pruned blocked run loses its worktree and branch, so it can no longer be resumed; Abort or Retry it instead. |

Source: `USAGE` in [cli.ts](../packages/daemon/src/cli.ts).
