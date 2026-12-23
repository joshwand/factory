# System architecture

The planned architecture is in
[factory-design.md](../knowledgeBase/designs/factory-design.md) sections 3 to 11.
This file records implemented behavior; keep approved plans in the design doc.

Implemented so far: library modules in `packages/core` and the `factoryd` process
with its `factory` CLI in `packages/daemon`. A running factoryd watches every valid
project in `config.yml`, queues runs (state `queued`) for triggered tasks, and its
run engine takes each run through worktree, prepare and plan to awaiting-plan, then (once something moves the run on) claim, implement, verify, review and evidence
to awaiting-human. An agent can ask the operator a question and wait for a reply sent
with `factory reply`. factoryd also serves an HTTP API (read routes, live events and
POST routes for replies, abort, retry and approve) and the web app's board and runs views. The review step stores its
review, and a review with an open red problem addressed to fix starts a fix loop (below). Steps can repeat in rounds:
`RunEngine.startRound(runId, "verify")` raises the run's round and reruns verify, review and
evidence; `startRound(runId, "fix", {source, statementIds?, own?, comment?})` starts at the fix step (the round-start event stores `{source, statements: [refs], comment?}`; an event stored before TASK-122.4 has `{source, text}` and still reads). The finished-step
checks, latest verify report, verify baseline, evidence-notes guard and attempt limit use the
current round, and a restart resumes it. Round 1 keeps its evidence in the run's evidence folder,
later rounds in `evidence/round-<n>/`. The fix loop, the sync step's conflict handling and `RunEngine.sendBack` call `startRound`. The evidence folder's `evidence.md` (the file the web app shows) is the
final round's bundle and links the earlier rounds. The evidence step (TASK-82.5) builds that page from the merged verify and review reports in the order of `evidence-presentation.md`: header, scorecard, problems, check after merge, decisions, walkthrough, coverage, then one collapsed block with the narrative, step costs, results and captured files. The merge, de-duplication, severity and scorecard rules are pure functions in `engine/evidence-page.ts`; the page never says which step raised an item, only that verify and review disagree. A requirement that can only be checked after merge is flagged by the optional `checkAfterMerge` field on a verify entry or a review problem. For a run that has statement rows (every run whose shoulds were written, TASK-122), the evidence step stores no `evidence_results`: it writes factory's rows (the problems it derives, a judged verdict per task item and check with the accepted artifacts, note and any rejected proof, and a not-reported verdict for each walkthrough frame it drops) in its done transaction and then renders `evidence.md` from the run's rows with `engine/evidence-from-rows.ts`, the same page (its Coverage marks a pass by a method weaker than the one the approved plan's `expectedMethods` named as weak, TASK-122.6) with each problem, decision and coverage row showing its statement id (`` `s12` `` after the bold title, after a decision's bold text and after the requirement in a coverage row; a problem folded from several rows lists every id). A should the round replaced or withdrew shows as a coverage row with that status, and one that replaces another shows `not yet judged` in that round (`engine/replacements.ts`). A finished evidence step whose `evidence.md` is missing (a crash between the transaction and the file write) writes it on the next pass. A run with no should rows (it began before the table) still uses `evidence_results` and the report-based render. The check-after-merge event payload is still computed from the report path. The web app rewrites the rendered evidence page after sanitizing it (severity dots, problem blocks with a reply slot, walkthrough figures, a collapsed file list); every rewrite fails open to plain markdown when a marker from the generator is missing (TASK-82.6).

**Target branch** (TASK-72.1, decision-2): the worktree step resolves the run's target with
`resolveTargetBranch` (`engine/target-branch.ts`): `feature/<parent id>` when the task has a parent
without the `featureBranch.optOutLabel` label (exact match, default `no-feature-branch`), else base. It
stores it in `runs.target_branch` (a run with none, from before the migration or before the worktree
step, targets base). `createRunWorktree` creates the feature branch from base when missing. Sync, the
conflict fix text, `diffRun`, `mergeRun` and `findMergeCommit` take the target; `baseBranch` is read only by
the main-checkout guard, held backlog writes and `commitPaths`. For a non-base target `mergeRun` builds the
merge in the temporary worktree and moves the branch with `git update-ref` expecting the tip it built on
(rebuild up to `MAX_MERGE_BUILDS`), touches no checkout, and refuses with `target-checked-out` (naming the
worktree) when any worktree has the branch checked out. Close-out still commits the task file on base. The
run API returns `targetBranch`; the merge output, final summary, merged comment and `factory approve`
name the branch.

**Feature merge run** (TASK-72.2, decision-2): a parent task with subtasks and without the opt-out label
waits under the hold kind `subtasks-open` (in `PENDING_HOLD_KINDS`; set in `decideTrigger` from the
`openSubtasks` the evaluator passes, even for a parent with earlier runs) until every subtask is Done or
archived (gone from the list), then gets a run like any other. When the parent newly enters ready with the
trigger assignee (`entered`, relative to the stored snapshot), `applyTaskList` returns a `cascade` and the
daemon (`runSubtaskCascade`, wired by `onSubtaskCascade`) assigns the trigger assignee to each eligible
direct and nested subtask and moves it to ready through the BacklogAdapter, so each queues through the normal
trigger (TASK-140). Eligibility is `subtasksToQueue`; it happens once per entry, on every project. The worktree step marks it with
`runs.feature_branch` (`feature/<task id>`) when `RunEngine.isFeatureParent` finds subtasks. The run
branch starts from the feature tip (`startBranch` of `createRunWorktree`; the target tip when the feature
branch does not exist) while `base_sha` and `target_branch` are the target (base, or the feature branch
above for a nested parent). Round 1 starts at sync (no implement or plan step). Verify, review and fix
prompts carry `FeatureMergeContext` (`engine/feature-merge.ts`: parent description, criteria, subtasks); the
fix step starts a fresh session when no implement or fix session exists. Approve merges as for any run;
`finishFeature` then calls `finishFeatureBranch` (delete when the tip is in the merge, else keep and list
the unmerged commits in the task comment), stores a `run.featureBranchFinished` event so a restart does not
repeat it, and the final summary lists each subtask id and title. `findMergeCommit` returns the target tip when
the branch is already deleted. The task API returns `subtasks` (from task snapshots) and runs return
`featureBranch`; the task page shows both.

**Sync** (TASK-30): a `sync` step (role and run state `sync`) runs before every verify, in the round's
stage order implement or fix, sync, verify, review, evidence. `RunEngine.sync` merges the base branch into
the run branch in the worktree with `git merge --no-ff` (`git/sync.ts`), reruns the setup commands when the
merge brought changes, and moves `runs.base_sha` to the base tip it merged, so every diff consumer shows
the run's own changes. It saves a `SyncOutput` (`engine/sync.ts`) on the step row. A conflict starts a fix
round with source `conflict` (not counted by `review.maxFixRounds`); the next sync blocks the run unless
the merge was resolved and committed. Because the branch contains the base tip, `mergeRun` sees no moved
base and runs no merge-time tests; a base that moved after the sync still gets them.

**Resume a blocked run** (TASK-59): `RunEngine.resumeRun(runId, actor, limits)` takes a `blocked` run back to
the state of the step that blocked it (the `step` of the run's latest `run.blocked` event; `claim` through
`evidence` can be resumed, `ResumeError` codes `not-found`, `not-blocked`, `stopping`, `not-resumable`,
`invalid-limit`) and kicks the engine, which skips finished steps and reruns that one in the same worktree and
branch. One transaction writes a `resumes` row (role, round, actor, turns, minutes, budget USD, and the id of
the run's newest step then), adds a budget raise to `runs.budget_extra_usd`, clears the run outcome, appends
`run.resumed` and sets the state. The step the resume starts carries `steps.resume_id` (`Store.pendingResume`
finds a resume no step has started). Turns and minutes replace the configured limits for that step only
(refused for steps that run no agent session); the budget is added to `perRunUsd` for every later step of the
run (`runBudgetUsd`). An agent step whose last attempt failed resumes that step's stored session id with a note:
`limitResumeNote` when its stored `exit_subtype` is a limit (`LIMIT_EXIT_NAMES`: max turns, wall clock, max
budget), else `blockedResumeNote` with the error; with no session id it starts fresh. A resume also resets the
attempt count (`MAX_STEP_ATTEMPTS`) for that step. `createRunWorktree` reuses a run branch that already exists
(relinks it at the run's path, base sha from the merge base with the target), so a worktree step that crashed
after creating the branch can be resumed. `POST /api/runs/:id/resume` takes an optional JSON body
`{actor, turns, minutes, budgetUsd}` (actor `web` or `cli`); run detail steps carry `resume` and the run detail
has `resumes`. `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]`
finds the task's run in `GET /api/runs` (the only blocked run, or the run number given) and posts to that route.
The web app's `BlockedActions.tsx` shows Resume next to Abort and Retry with optional limit fields, the step table
has a Resume column, and the task page shows a live `Resumed by ...` line (`ResumeNotice`).

**Send back, live abort and plan versions** (TASK-31): `RunEngine.sendBack(runId, comment, actor)` (`SendBackError` codes
`not-found`, `empty-comment`, `not-sendable`, `open-question`, `stopping`) handles both waits. For an `awaiting-human` run
with no open question it stores a `send_back` decision (the trimmed comment, with its `at` time), calls
`startRound(runId, "fix", {source: "human", statementIds: <open problems addressed to fix>, comment: <text>})` in the same transaction, stores the comment as a `note` statement authored `operator` (round N, no step, `data.source` `send-back`) and comments on the task; human rounds are
not counted against `review.maxFixRounds` (only `source: "review"` and `source: "verify"` rounds are). For an `awaiting-plan` run it stores the
`send_back` decision, appends `run.planRevision` ({version, comment, lastStepId}) and sets the run to `plan`: the plan
step reruns as a new step row (`runAskableStep` ignores plan steps up to the event's `lastStepId`), its prompt carries
the previous version and the comment (`PlanRevision` in `plan.ts`, a fresh session), the run parks in `awaiting-plan`
again and the round stays 1. Plan version N is the Nth finished plan step (`RunEngine.planVersions`); the latest one is the
approved plan. `abortRun` and `retryRun` accept blocked, awaiting-human, queued and in-flight runs (`LIVE_ABORT_RUN_STATES`;
retry not awaiting-plan; `merging` is refused): for a run the engine is processing they fire the run's abort
signal, wait up to `ABORT_WAIT_MS` (option `abortWaitMs`) for its work to end, then in one transaction set `aborted`, store
the `abort` decision and add the task comment (`session stopped in state: ...`). `humanWaitMs` (`engine/human-wait.ts`) gives
each decision's wait: its time minus the entry into `awaiting-human` or `awaiting-plan` (null when the run was not waiting).
HTTP: `POST /api/runs/:id/send-back` with `{text, actor?}` (400 empty or malformed, 404, 409, 503); the run detail has
`decisions[].waitedMs`, `plan.version` and `plan.versions` (version, stepId, madeAt, comment, both plan texts). The web
plan view shows the version, the comment that asked for it and earlier versions; there is no send-back box yet (TASK-20).
`RunEngine.runEvents` lists events newest first (the store's order).

A statement can name earlier statements of its kind in `replaces`, and a verdict `withdrawn` takes one back. The engine drops a review row whose `replaces` or withdrawal the author rules refuse (`checkStatementRows`, `checkWithdrawals` in `engine/statements.ts`) and logs why; `openThreads` leaves out a replaced or withdrawn problem or choice, and the page shows a replacing problem or choice with the ids it replaces.

**Approve and merge** (TASK-64): `RunEngine.approveRun(runId, actor)` accepts only an
`awaiting-human` run with no open question (`ApproveError` codes `not-found`, `stopping`,
`not-awaiting-human`, `open-question`). In one transaction it stores an `approve` decision, sets
the run to `merging` (resumable) and appends `run.approved`, then kicks the engine. The loop takes
`merging` runs before other runs and runs a `merge` step: `mergeRun` (`git/worktrees.ts`) builds
the `--no-ff` merge in a temporary worktree; when the branch's merge base is not the base tip it
releases the main-checkout mutex, runs prepare's file copy and setup plus `verify.tests` in that
worktree (logs in `evidence/merge/attempt-N-*.log`, each command bounded by `perStepMinutes`),
retakes the mutex and rebuilds if base moved meanwhile. Base advances by `git merge --ff-only` in
the main checkout, so only edits to files the merge touches block it (`local-changes`); an
off-base checkout is `main-not-on-base`. The step ends `done` either way and saves a
`MergeStepOutput` (`merged` with merge and close shas, or `refused` with reason, detail, files and
test log); a refusal returns the run to `awaiting-human` with a task comment. Refusal reasons are
`conflict`, `tests-failed`, `main-not-on-base`, `local-changes`, `uncommitted-changes` (tracked edits
left in the run worktree, checked before merging) and `merge-failed` (any other error in the step,
so an approved run is never blocked). Engine stop kills merge-time commands, removes the temporary
worktree and leaves the run `merging` with the step interrupted; engine start removes leftover
temporary merge worktrees. `run.mergeTested` is recorded after merge-time tests pass and before base
advances, so a crash after the fast-forward still reports the tests. After a merge the
close-out ticks criteria whose stored evidence result is `pass` and whose text still matches (for a run with statement rows, `passedItemNumbersFromStatements` ticks an item whose should's effective status in the final round is exactly `pass`, from `engine/effective-status.ts`: verify's verdict unless factory or review replied with a status that is not met, which makes it not met; a qualified pass is never ticked; the item's text must still equal the should's title; `evidence_results` is then only for runs that began before the table)
(`BacklogAdapter.checkItems`), writes a final summary (implement and fix steps now save their
summary as step output), sets the task done, commits the task file alone (`commitPaths`, message
`Close TASK-N`), removes the worktree and branch and marks the run `done`. Events `run.merged`,
`run.closeWritten` and `run.closed`, plus `findMergeCommit` and an ancestor check, keep a restart
from merging or closing twice. The evidence step stores the round's Check after merge lines as a
`run.checkAfterMerge` event (empty list when none); the close-out then creates one follow-up task per
line of the final round (`BacklogAdapter.createTask`, title `Check after merge: ...`, unassigned, To Do,
linked to the run's task by `--dep`, never `--parent`), guarded by one `run.followUpCreated` event per
line, and commits the new task files in the same `Close TASK-N` commit. Create failures go in the
close-out problems. Close-out problems after the merge do not block the run; they go in
the run outcome. `POST /api/runs/:id/approve` calls it with actor `web`, or `cli` from an optional body `{"actor"}`
(only `web` and `cli` are accepted); the open-question refusal uses `hasReplyableQuestion`, the same
rule as the run summary's `openQuestion`; run detail has `merge`
(the latest merge step output) and run summaries have `openQuestion`. `RunEngine.resolveMergeConflicts(runId, comment, actor)` (TASK-136; `ResolveConflictsError` codes `not-found`, `not-conflicted`, `open-question`, `busy`, `merge-failed`, `stopping`) starts a conflict fix round from a run whose newest step is a merge refused for `conflict`: it merges the target tip into the run worktree (markers left), moves `base_sha`, appends `run.conflictResolveRequested` (actor, round, `to`, files, comment) and `startRound(runId, "fix", {source: "conflict", own, comment})`, stores a non-blank comment as an operator `note` statement, and comments on the task; the fix prompt shows the comment under "Operator's guidance on combining the two sides:". A clean fresh merge starts a verify round instead, and a merge left in progress is reused. `checkConflictResolved` reads the files from that event when the previous sync output lists none. It adds no decision row and does not count against `review.maxFixRounds`. `POST /api/runs/:id/resolve-conflicts` (optional body `{text, actor}`; 404 `not-found`; 409 `not-conflicted`, `open-question`, `busy`, `merge-failed`; 503 `stopping` or no engine) returns the run detail plus `conflictResolution` ({round, outcome}); `factory resolve-conflicts <run-id> [comment...]` (`resolve-conflicts.ts`, a lone `-` reads stdin) posts to it; the web app's `ResolveConflictsAction.tsx` is the button and guidance box on the task page (`canResolveConflicts`, from the merge output and newest step) and the board card (`canResolveConflictsFromStatus`, from the run's `merge-refused` status with reason `conflict`). `factory approve <run-id>`
posts to that route and waits for the outcome (`--no-wait`, `--wait-timeout`, default 2h; connection errors are retried for 60 s); the
web app's `ApproveActions.tsx` shows Approve with a Confirm step on the task page and board card,
the merging state (or that it waits for the current run) and the outcome. `ReviewActions.tsx` (TASK-20)
adds Send back (a comment box, Ctrl or Cmd+Enter sends, posts `{text}` to `/send-back`) for a review-ready run
and Abort with a confirm step for any open run except blocked, plan-waiting and merging ones (`canAbortLive` in
`lib/runs.ts`, mirroring the engine's `LIVE_ABORT_RUN_STATES`); `PlanActions` has Send back too. `waitingOn`
(`lib/runs.ts`) says whether a run waits on a question, review, unblock or plan, using the open-question flag, so the
reply box and the review buttons never show together. Run summaries carry `openQuestions` (id and text, from
`replyableQuestions`), so the Needs you strip (`NeedsYou.tsx`) shows the question and a `ReplyForm` and
refetches that project's tasks after a reply; `useFactoryData` also refetches a project's tasks on a `run`
message with state `awaiting-human`, because the message has no question text. The diff route shows a merged
run whose branch was deleted from its merge commit's second parent.

**Plan step** (TASK-71.1, decision-1): a run from the trigger starts as `queued` with no claim step. The
engine runs `worktree`, `prepare`, then `plan`, and parks the run in `awaiting-plan`; claim no longer runs
first, so the task keeps its ready status while factory plans. `RunEngine.plan` is an askable step (run state
and role `plan`, `RUN_STATE_FOR_ROLE`): a read-only session (`PLAN_TOOLS`: Read, Grep, Glob; the guard hook
still applies) in the run worktree on `models.plan` (project block, else global, else the implement model),
limited by `perRunUsd` and the per-step limits like every agent step, rerun after a restart up to
`MAX_STEP_ATTEMPTS`. Its prompt (`engine/plan.ts`, `buildPlanPrompt`) carries the task and its Implementation
Plan with factory run sections relabelled "Previous run N" (`labelPreviousRunPlans` in `backlog/plan.ts`) and
asks for a verdict on the existing plan. The structured output (`planOutputSchema`) is the implementation
plan, the verification plan (markdown), `scenarios` ({name, spec, steps}, names unique) and `expectedMethods` ({kind: ac|dod, number, method: observed|test|read}) as lists that the markdown no longer repeats (TASK-122.6; scenarios may be empty; `expectedMethods` number acceptance criteria as after `criteriaChanges`, and the plan step drops entries out of range or repeated and logs items with no method (`checkExpectedMethods`); the stored form defaults both to `[]`, so plans stored earlier parse and keep their markdown; `verificationPlanMarkdown` renders the lists back under `### Scenarios` and `### Expected methods` for the task's plan text, the verify, review, implement and revision prompts; the API returns the raw markdown with the lists beside it), `context` ({path, why}; each path is meant to be relative to the worktree and inside it, or an absolute path
inside a run evidence folder `<home>/runs/<run id>/evidence/...`; an empty list needs `contextEmptyReason`) and `existingPlan` ({verdict: none|sufficient|insufficient, reason}).
The schema accepts any path text, so one bad path never throws the plan away. After the session
`splitContextEntries` drops the entries that are neither worktree-relative nor evidence paths (empty,
absolute elsewhere, `~`, leaving the worktree through `..`, and an evidence path that uses `..`) and
factory saves the step row as a `PlanStepOutput` with `context` (usable entries only), `rejectedContext`
({path, reason}, default `[]` for older rows) and `missingContext`: the usable paths absent from the
worktree or resolving outside it through a symlink, or for an evidence path outside its real evidence
folder (`missingContextPaths`). Implement and verify run with bypassPermissions and a guard that blocks
only writes, so they can read evidence paths. A session without a valid plan blocks the run. When the step finishes the engine sets `awaiting-plan` and comments
`executor: factory / run: <id> / plan: waiting for approval` on the task, even when the agent judged the
existing plan sufficient. `awaiting-plan` is not in `RESUMABLE_RUN_STATES` and `nextRun` ignores it, so the
engine never picks the run up on its own; the watcher still closes it when its task moves to done. A run whose
claim step is already done (claimed before this build) skips the plan step. After something moves a planned
run on (plan approval, a later task) the next pass finds the plan step done and the claim step missing, and
claims then implements. A question asked during plan puts the run in `awaiting-human` with an open question
(`replyTarget` accepts the plan role), so the run summary shows `awaiting-human` with `openQuestion: true`,
while a plan waiting for approval shows `awaiting-plan` with `openQuestion: false`; `RunEngine.reply` on an
`awaiting-plan` run refuses with `not-waiting` and a message naming plan approval. The web app counts
`awaiting-plan` as needing the human. A blocked run's comment (`blockedComment`) already names the executor
and run, which covers blocks before the claim. Plan approval is described under "Plan approval" below; the web view of the plan is under "Plan view".

**Run labels** (TASK-100): while a task has an open run its Backlog task file carries one label,
`factory:<run state>` (`RUN_LABEL_PREFIX`, for example `factory:queued`, `factory:plan`,
`factory:awaiting-human`, `factory:blocked`), so `backlog task list -l factory:blocked`, the TUI and the board
show factory's state. `RunLabelSync` (`engine/run-labels.ts`) subscribes to `Store.onChange`, so the runs the
watcher creates and closes are covered as well as the engine's own transitions. Per task it takes one pass at
a time and each pass reads the newest state, so a quick series of states makes few writes. It reads the task's
labels (10 s timeout), then calls `BacklogAdapter.setLabels`, which adds the wanted label and removes any other
`factory:` label; labels without the prefix (operator labels, `no-feature-branch`) are never touched. The label
comes from the task's newest open run; with no open run (`done`, `aborted`, see `RUN_LABEL_TERMINAL_STATES`)
the `factory:` labels are removed. `closeTask` removes the label itself before the `Close <task>` commit, so
history never has a stale label. A failed write is logged at warn level and dropped; it never changes a run.
factoryd (`engine-host.ts` shares the engine's adapters, so label writes queue behind the engine's and are
held with them while the main checkout is off base) calls `reconcile` once at startup, which labels the tasks
of open runs (parked ones produce no store change) and clears `factory:` labels on tasks with no open run.
Labels are not part of `taskPlanDigest` and not an input to the watcher trigger, so a label write re-triggers
nothing.

**Plan view** (TASK-71.3, decision-1): the plan step saves `taskDigest` with its output (`taskPlanDigest` in
`engine/plan.ts`: a sha256 of the task's title, description, acceptance criteria and definition of done texts,
references and implementation plan; status, assignees and comments are left out because factory writes them).
`GET /api/runs/:id` returns `plan` (the stored output without the digest, plus `taskChanged`; the plan page shows its `scenarios` and `expectedMethods` blocks, and each earlier version's) for any run with a
finished plan step, else null. `taskChanged` is computed only while the run is `awaiting-plan`: the daemon's
task reader (`createTaskDetailReader`) returns a `planDigest` of the task as it is now, and the run detail
compares it with the stored one; it is null when the task cannot be read or the plan predates the digest
(`/tasks/:id` strips `planDigest` from `detail`). The web task page shows, for an `awaiting-plan` run,
a "Plan to approve" section (`PlanReview.tsx`: the agent's verdict on the existing plan with its reason, or a
message that the task had no plan; the implementation plan and verification plan as preformatted text; the
context list with a "missing" chip on paths in `missingContext`, then a "rejected" list with each
rejected path and its reason; a notice when `taskChanged` is true) and
`PlanActions` in the Run section: Approve plan (first click shows Confirm approve plan and Cancel, as Approve
does) posts `/approve-plan`, Abort posts `/abort`; each shows its outcome or the message for the error code
(`not-awaiting-plan` and `not-blocked` read as no longer waiting for plan approval). The merge Approve and
Retry never show for `awaiting-plan` (`canApprove` needs `awaiting-human`; Retry is blocked-only). `stateLabel`
(`lib/runs.ts`) is what the board card and the Needs you strip print: `awaiting-plan` is "Plan to approve",
`awaiting-human` is "Ready for review", other states show as they are (a queued run shows its queue place); the Runs view and task page use the same label.
A question asked during plan shows as `awaiting-human` with an open question, so the task page shows the reply form.

**Plan approval** (TASK-71.2, decision-1): `RunEngine.approvePlan(runId, actor)` accepts only an
`awaiting-plan` run (`ApprovePlanError` codes `not-found`, `not-awaiting-plan`, `stopping`). In one
transaction it stores a decision of kind `approve-plan` (the `decisions` table's kind check was widened by
a migration), sets the run to `claimed` and appends `run.planApproved`; then it comments on the task
(`plan: approved by <actor>`, plus the plan's `missingContext` and `rejectedContext` paths, which never refuse an approval) and
kicks the engine. Entry points: `POST /api/runs/:id/approve-plan` (body actor `web` or `cli`, 404/409/503
for the three codes); `factory approve <run>`, which posts `/approve` first and, when that answers
`not-awaiting-human` and the run is `awaiting-plan`, posts `/approve-plan` and prints that the plan was
approved and the run moves to implement (an awaiting-human run keeps the merge flow); and a hand move of the task
to the active status, actor `backlog`: `applyTaskList` returns `planApprovals` (open `awaiting-plan` runs
whose task is in the active status, found on every evaluation) and `ProjectWatcher` passes each to
`onPlanApprovedByHand`, which factoryd wires to `approvePlan(run.id, "backlog")` (a `not-awaiting-plan` refusal
from a repeat emission is ignored); when the move came before the run parked, `parkForPlanApproval` reads the
task status and approves itself. A task already in the active status when planning began (a retried run, whose task stayed In Progress) does not count: the plan step appends a `run.planStarted` event with `taskActive`, and both `parkForPlanApproval` and `runsApprovedByHand` skip a run whose event says true, so that run waits for the web app or `factory approve`. A parent's feature merge run (`run.featureBranch`) has no plan step and no base-sync; it is claimed at once. `approvePlan` writes, in its transaction, one `should` statement per scenario step of the latest done plan step (data: scenario, spec, step, text, `planStepId`; once per plan step; none for a plan with no scenarios); `hasShoulds` ignores them, and the verify prompt lists them by id (`stepVerdicts`). The claim step runs after approval: it writes the approved plan with
`mergePlan` (implementation and verification plan under `### ` headings in the run's marked section; a rerun
after a crash replaces it, a write held while main is off base is replayed), sets the active status only when
the task is not already in it and comments `starting: implement`. Then a `base-sync` step (role
`base-sync`, run state `sync`, only for runs that have a plan step and no implement step yet) merges the base
branch into the run branch with `doSync`; a conflict blocks the run. `RunEngine.abortRun` also accepts an
`awaiting-plan` run (decision `abort`, comment `plan: aborted by <actor>`, no status write, so the task
stays ready); `retryRun` still needs `blocked`. A task moved to done closes an `awaiting-plan` run like an
`awaiting-human` one. The web `RunSummary` state type lists `awaiting-plan` (`RUN_STATES`).

**Concurrency** (TASK-23): `RunEngine.drain` starts runs while limits allow: global `concurrencyLimit` (config.yml,
default 3, applied live through a config subscription) and per-project `concurrencyLimit` (factory.yml, default 1).
Only runs the engine is processing occupy slots. The first pass after `start()` resumes every mid-flight run whatever the
limits; afterwards a run moved back into flight (reply, approve, send-back) and queued runs need a free slot, mid-flight first. Order is in `engine/scheduling.ts`: merging, mid-flight, then
queued by task priority, ordinal and run id. Each run runs inside an `AsyncLocalStorage` scope holding its own
`AbortController`; `stop()` aborts all of them. `processNext()` still processes one run ignoring limits (tests). Run
summaries have `queuePosition`; the web app shows "queued (#N)".

**Verify test run** (TASK-126): when `verify.tests` is set, `RunEngine.verify` runs the command itself (`RunEngine.factoryTestRun`,
`engine/test-run.ts`) in the worktree after the dev server and the round's baseline snapshot and before the verify session. The run is a
`test-run` step row (output: command, exit code, `log`, `logSha256`, `head`, `revisionKey`) with its log in the round's evidence folder as
`test-run.log` (`test-run-<n>.log` for a later run of the round). A nonzero exit goes to verify; a timeout, launch failure, kill or unusable log
blocks the run; an abort leaves the row interrupted. A done result is reused within the round while the command, the worktree revision and the log's
sha256 are unchanged. Verify's prompt carries the result; `recordVerifyOutcome` stores `testRun` from factory's values plus the agent's `failures`
and `excerpt`, blocks when the log's hash changed, and keeps the failure-listing, ANSI-stripped transcript check and base comparison.
`storedVerifyReportSchema` still reads reports whose agent supplied the whole `testRun`.

**Verify submission** (TASK-127): verify's report comes only from the `submit_report` tool on the `factory` MCP server (added by
`createQuestionCollector` when `runAgentStep` is given a `submitReport` handler; the tool advertises the report's top-level fields with their
JSON Schema and accepts any value, so every call reaches factory's validation). Verify's session has no `outputFormat`, so the final
`structured_output`, a fenced json block and the SDK's early output are never read. `validateVerifySubmission` (`engine/verify-submission.ts`,
side-effect free: it reads the test log, writes nothing) checks the report schema (Zod issues flattened to paths such as `walkthrough[2].steps[1]`,
including the step frame rule and the qualified-pass qualifier) and, when `verify.tests` is set, the saved log (readable, non-empty, not a
reserved file, sha256 equal to factory's) and the listed failing tests against the ANSI-stripped log. `recordVerifyOutcome` runs the same function
again before it saves. A call answers JSON: `accepted`, `attempt` ("2 of 3"), `remaining`, `message` and, on a rejection, every error with
`path`, `reason` and `guidance` (never advice to change a verdict, status or exit code). At most `MAX_VERIFY_SUBMISSIONS` (3) count per verify
step, stored as `run.verifySubmission` events (run, round, step, attempt, outcome `accepted`/`rejected`/`exhausted`/`refused-safety`/`duplicate`,
short reasons, never the report) counted from the round's events after the last resume (`attemptBoundary`), so restarts and questions keep the
count and an operator resume resets it. Calls of one session run one at a time. A call is refused without using a submission (a worktree change
writes a `refused-safety` event; an abort or stopping engine only logs) or without any write (after an acceptance or after the limit). An
acceptance saves the agent's report on the verify step row and appends its event in one transaction after re-checking that none is accepted. A
rejection writes only the event and one log line (`verify report submission`: run, step, attempt, outcome, reasons). After the session the worktree
check, budget, limit and abort handling come first and discard an unpublished report; then an accepted report is rechecked and published
(`recordVerifyOutcome`: `testRun`, drive guidance block, base comparison, which runs only after acceptance), and no accepted report blocks the run
with the attempt count and the last rejection's paths and guidance (`VERIFY_BLOCK.submissionsRejected`, `submissionRejectedFinal`, `noSubmission`).
A restart after an acceptance whose step was interrupted publishes the stored report without a new session. The runner takes
`SessionRunInput.isSubmissionAccepted`: once true it starts the `STRUCTURED_OUTPUT_GRACE_MS` timer and ends a session that sends no result as a
success with no `output` (`factory_ended_after_output`; a wall-clock limit after acceptance does the same).

**Fix loop** (TASK-13, reworked in TASK-122.4): after a review that leaves an open red problem with `next: fix` (the review reports `next` per problem: fix, verify, operator, later or nobody; a red problem addressed to the operator or to verify starts no round), and while the run has started fewer
than `review.maxFixRounds` automatic rounds (counted from stored `run.roundStarted` events whose fix
source is `review` or `verify`, so a restart keeps the count; 0 means no fix step), the engine calls
`startRound(runId, "fix", {source: "review", statementIds: <every open problem with next: fix>})`; a review stored before `next` existed (it has a `blocking` flag) starts a round from that flag with the review text as the comment. The fix prompt gives each listed statement in full and asks for one verdict per id (`addressed` or `declined` with a reason; stored as `fix:<model>` verdict rows; addressed does not close the problem). A verify step whose test rerun exits non-zero
(and has no other problem) and has failures the base-tests comparison does not show failing on base starts a round the same way with source `verify` (TASK-85, `RunEngine.startVerifyFixRound`;
the fix text from `verifyFailureFixText` in `engine/fix.ts`, stored as a factory `note` statement with `next: fix` and passed as the round's `own` row (a sync conflict does the same with source `conflict`): command, exit code, the new failing test names from the base-tests step's comparison and the excerpt from the
verify report's optional `testRun.excerpt`, or the saved log's tail, and the full log's path);
when no automatic round remains the run blocks with "the tests still fail after N fix rounds". Other verify blocks
(worktree changed, dev server, no drive guidance, no accepted report after three submissions or a transcript problem, failures all already failing on base start no round and no block either) start no round. The run page shows such a step as "fix (failed verify)". The fix step (`RunEngine.fix`,
run state `fix`, role `fix`, `engine/fix.ts`) resumes the latest implement or fix session on the
implement model (`models.fix` no longer exists), can ask the operator, and its summary is appended
to the task notes as "Fix round N (<source label>)". The round then runs verify, review and evidence. From round 2 the fix, verify and review prompts list the run's open problems and choices by id and the operator's statements (`engine/threads.ts`, `RunEngine.threadsFor`); the review answers each listed one by id in `threadVerdicts` and the earlier review's markdown is no longer pasted. The fix prompt lists the problems addressed to fix under "Open problems to fix" next to the round's own input. When rounds run out the run still goes to evidence, whose bundle and
notes say the review still blocks and quote it.

- **Config** (`config/`): `FACTORY_HOME` (default `~/.factory`) is created with a
  default `config.yml` on first use and never overwritten. Global config fields:
  `projects` (paths), `webPort` (4747), `concurrencyLimit` (3), `restartOnNewBuild` (true), `models`, `budgets`.
  The hand-written reference for every field is `docs/configuration.md`.
  A project is loaded from its main checkout: `factory.yml` at the root plus the
  Backlog.md config (its `auto_commit` is read into `LoadedProject.autoCommit`)
  found at `backlog.config.yml`, `backlog/config.yml` or
  `.backlog/config.yml` (honouring `backlog_directory`). Every `statusMap` value must
  be one of the project's statuses. An invalid project comes back disabled with typed
  errors naming file and field; other projects still load. Per-project `models` and
  `budgets` are not merged with the global ones by the loader. `models.verify` and `models.plan` are
  optional and the engine falls back to the same block's `implement` model. A `models`
  block whose `review` equals its `implement` (compared trimmed and case-insensitive,
  defaults included) is rejected with `REVIEW_MODEL_MATCHES_IMPLEMENT_MESSAGE`, in
  global and project config; the review step re-checks it and blocks the run. `verify`
  is `{tests?: string, app?: {start?: string, url: string, instructions?: string}}`
  (an old list-shaped `verify` is rejected with a message saying so; `url` is
  required when `app` is given, and a `{port}` in it needs `start`; `verify`, `verify.app`
  and the `steps` blocks reject unknown keys, so a typo is an error, and `verify.app.mcp`
  gets a message pointing at `steps.verify.mcp`). `steps.implement` and `steps.verify` each take
  `mcp: {allow: string[], deny: string[]}` (see MCP discovery).
- **Store** (`store/`): one SQLite file, WAL, foreign keys on, migrations tracked in
  `PRAGMA user_version`. Timestamps are epoch milliseconds. Tables: projects,
  task_snapshots, runs, steps (session metrics are columns on steps; no sessions
  table), review_findings, decisions, events, held_writes, questions (migration 3), evidence_results (migration 4; `steps` also gained a nullable `output` TEXT column holding a step's structured report as JSON). Migration 11 adds `statements` (run-statements.md, build step 1): one row per statement with `ref` (short id `s1`, `s2`, ... unique per run through a unique index on run and ref, assigned when the row is inserted), `kind` (should, verdict, problem, choice, note), `title`, `body`, JSON `about`, `reply_to`, `replaces` and `proof`, `next` (fix, verify, operator, later or null), `status`, `severity`, JSON `data`, `author` (`verify:<model>`, `review:<model>`, `factory`), `step_id` (null for the shoulds factory writes from the task), `ordinal` within the step's batch (unique with the step), `round` and `at`. Rows are never edited. `Store.addStatements(runId, stepId, round, rows)` writes a batch in one transaction and does nothing when the step already has rows; `listStatements(runId, {round?, kind?})` returns rows with no step and rows of a step that is `done` and is the latest done step of its role and round, so rows of failed, interrupted and superseded attempts are ignored. Rows cascade with the run. The evidence page and Approve read them for a run that has should rows; the prompts list the open ones (TASK-122.3): a problem or choice is open until its latest verdict with a thread status (`confirmed`, `partly addressed`, `not addressed`, `approved while open`) is a closing one (`confirmed` or `approved while open`), so a later `not addressed` reopens it (`openThreads` in `engine/threads.ts`). The review step stores its `threadVerdicts` as verdict rows by id and logs and drops an id factory did not list; the verify and evidence steps write a problem of their own (derived problems, check-after-merge problems) only when no open earlier one has the same title and subject, and close an earlier one they no longer produce with a factory `confirmed` verdict (`reconcileOwnProblems`). `approveRun` writes an operator verdict `approved while open` on every thread still open, in the same transaction as the `approve` decision. The evidence page of a round also shows the problems and choices still open from earlier rounds, once each, with "(raised in round N)". Migration 6 adds a nullable `auth_source` TEXT column to `steps`: the `apiKeySource` of the session's system init message, written by `SdkSessionRunner.run` as soon as init arrives (null when none arrives; a resumed fix session has its own step row and records again). `"none"` (the CLI login) and `"oauth"` (a `CLAUDE_CODE_OAUTH_TOKEN` subscription token) are the subscription (`SUBSCRIPTION_AUTH_SOURCES`); `RunEngine` logs any other value at warn the moment the init message arrives, once per step (`ENGINE_LOG.nonSubscriptionCredential`, with run id, step id, role and `authSource`; it watches the session through the `onMessage` callback it passes to `runner.run`, and a logging failure never changes the step outcome), the run detail API returns it as `authSource` on each step, and the task page step table shows a warning under the role. Migration 5 adds `round` (default 1) to `steps` and `runs`: the run's current round, stamped on each step `createStep` makes; `listSteps(runId, round?)` and `latestStepOutput(runId, role, state, round?)` can filter by it. A `questions` row is one question an agent
  asked the operator: run, step, question text and `asked_at`, with `reply` and
  `replied_at` null until answered. Rows are deleted with their run or step. A run is open unless its
  state is `done` or `aborted`; run and step states are free text.
- **Git** (`git/`): every operation runs under `mainCheckoutMutex` keyed by the
  checkout's realpath. Run worktrees are `<home>/worktrees/<slug>/<task>-r<n>` on
  branch `factory/<task>-r<n>`. `mergeRun` merges `--no-ff` in a detached temporary
  worktree under `<home>/tmp/`, then fast-forwards the main checkout only when it is
  on base and has no tracked changes. Otherwise it returns `waiting` (main not on
  base, dirty, or an untracked file would be overwritten) and keeps the merge commit
  at `refs/factory/pending-merge/<branch>`; a conflict leaves the main checkout
  untouched and returns the conflicted files. The main checkout's branch is never
  switched. `diffRun` always passes `-c core.quotepath=false` (non-ASCII paths stay
  unescaped), `--no-ext-diff` and `--src-prefix=a/ --dst-prefix=b/`, so the user's git
  config (`diff.external`, `diff.noprefix`, `diff.mnemonicPrefix`) cannot change the
  output; `files` is in the same order as the `diff --git` blocks in `unified`.
- **Backlog adapter** (`backlog/`): runs the `backlog` CLI (resolved once as the
  binary next to `process.execPath`, with `ASDF_NODEJS_VERSION` and `BACKLOG_CWD`
  set, so it works from any cwd) against a project's main checkout, every call under
  `mainCheckoutMutex` keyed by the checkout's realpath (the same key as the git
  module). Reads parse `task list --json` and `task view --json` (schemaVersion 1,
  extra fields tolerated). Writes (status, assignees, comment, append notes, final
  summary, labels via `setLabels` with `--add-label` and `--remove-label`) go through `task edit`, which has no JSON output. `editCriteria` and
  `editDefinitionOfDone` are read-modify-write ops: each re-reads the task inside every attempt, checks the number and text of
  each item it changes, and commits the task file on the base branch (subjects `CRITERIA_COMMIT_SUBJECT` and
  `DOD_COMMIT_SUBJECT`). The Definition of Done edit removes and adds items only (Backlog cannot reword one in place),
  and neither op reads or writes the project's Backlog config, whose `definition_of_done` defaults Backlog copies into a task
  when it creates it. A lock collision is
  recognised by a non-zero exit plus the CLI's documented "is being modified by
  another process" text, because the CLI offers no structured signal, and retried
  with exponential backoff and jitter (8 attempts). Before each write the adapter
  checks the checkout's branch; off base, the write goes to a `WriteQueue` (only an
  in-memory implementation so far) and is replayed in order, ahead of new writes,
  once the checkout is back on base. A detached HEAD is an error. The exec function
  takes an optional `timeoutMs`: a child that runs longer gets SIGTERM, then SIGKILL
  after a short grace period, and the call rejects with `ExecTimeoutError`. `getTask`
  takes an optional `{timeoutMs}` that it passes through.
- **Session runner** (`runner/`): `SessionRunner` interface and `SdkSessionRunner`
  over `@anthropic-ai/claude-agent-sdk` 0.3.332. Options always passed: `cwd`,
  `model`, `permissionMode: bypassPermissions` with `allowDangerouslySkipPermissions`,
  `settingSources: ['project','user']`, `mcpServers` (default none; agent steps pass the in-process `factory` server, see
  Engine) with `strictMcpConfig: true`, an allowlisted `env` (the SDK's `env` replaces the child
  environment; `ANTHROPIC_API_KEY` is always dropped), `maxTurns`, `maxBudgetUsd`, an
  `AbortController`, and `spawnClaudeCodeProcess` so the runner spawns the child
  itself and records its pid on the step (cleared at step end). Optional: `resume`,
  `tools`, PreToolUse `hooks`, and `outputFormat` with a draft-7 JSON schema from the
  caller's zod schema (`outputJsonSchema` in `runner/structured-output.ts`; the CLI rejects
  zod's default 2020-12 schema). The CLI checks each `StructuredOutput` call against that JSON
  schema and returns the errors to the agent, which retries in the same session. Zod refinements
  do not appear in the JSON schema, so a rule the agent must meet in-session is written as schema
  structure (a union, a required field) and the refinement alone is checked only after the session ends; the result's
  `structured_output` is validated, with a fenced json block as fallback (verify sets no `outputSchema`: its report comes from the `submit_report` tool, see Verify submission). Every session
  also gets `settings: {autoMemoryEnabled: false}`, and its prompt is a streaming
  input whose first user message is `/rename [factory] <task-id> <step>` (Claude Code
  answers it locally with its own result and writes a `custom-title` transcript
  line), followed by the step prompt; the stream stays open until a second result
  arrives. The step's result is the second result; a query that ends with only the
  rename's result is `error_no_result`. Assistant messages before the first result
  are not counted as turns. An optional `signal` aborts the
  query; the result is `exitSubtype: factory_aborted` (`FACTORY_ABORTED_SUBTYPE`),
  `isError`, no limit hit, and the step's child pid is kept. Factory's
  own wall-clock limit and a turn limit (SDK limit + 1) abort the query. Factory counts a turn as one model response: the SDK sends one assistant message per content block, so consecutive top-level assistant messages sharing a `message.id` count once (a message with no id counts once). Metrics come
  from the result message, tokens summed over `modelUsage`. The runner never sets a
  step's state; the engine owns it. A structured-output step uses extra turns for
  the output tool call. When the session has made a schema-valid `StructuredOutput` tool
  call after the rename result and no final result follows within
  `STRUCTURED_OUTPUT_GRACE_MS` (30 s; background shell tasks keep the CLI from sending the
  result), the runner SIGKILLs the child, its process group and every descendant (the
  child is spawned `detached`; descendants come from the process table, read before
  anything dies), then aborts the query and returns the step as successful with that output,
  `exitSubtype: factory_ended_after_output` (`FACTORY_ENDED_AFTER_OUTPUT_SUBTYPE`) and no
  limit. The engine logs it (`endedAfterOutputLog`) and appends `ENDED_AFTER_OUTPUT_NOTE` to
  the step's task notes. A wall-clock limit that fires after valid output ends the session the same way (output kept, same subtype, no limit hit); a later valid output call replaces an earlier one. A result that arrives in time, a schema-invalid output, a turn limit
  or a caller abort leave the normal paths unchanged. State is per session, so
  concurrent runs do not affect each other.
- **factoryd and CLI** (`packages/daemon`): `factory start [--detach]|stop|restart`, `projects
  add|list|remove`, `worktrees prune [--max-age]`, `reply <run-id> <text...>` (a lone `-` as the text
  reads the reply from stdin). The hand-written reference for every command and option is `docs/cli.md`; update it when `cli.ts` or a command module changes. The `update-docs` skill (`.claude/skills/update-docs/`) says which docs page each source area affects and how to check it. State is `FACTORY_HOME/state.db`;
  `factoryd.json` {pid, version, startedAt, port, token} is written atomically and a second start
  is refused while a live factoryd holds it (pid alive and `ps` command line matches
  factoryd). The version is the factory repo's short git sha (+`-dirty`), resolved
  at start. At start, after the instance file is acquired (so no other live factoryd owns
  the home) and before orphan cleanup and the engine, every step row still `running` is marked
  interrupted (keeping its child pid), so `state.db` never shows a running step without a live
  factoryd; run states are left for the engine to resume. SIGTERM/SIGINT mark running steps interrupted (keeping their child pid),
  run registered shutdown callbacks within 10 s, remove `factoryd.json` and exit. On
  start, interrupted or running steps' child pids are signalled only if alive and the
  command line is the SDK's claude binary (`claude-agent-sdk` and
  `--output-format stream-json`). `projects add/remove` edit `config.yml` through the
  yaml Document API, keeping comments; a config watcher reloads it on change and
  publishes the result. Logs: `FACTORY_HOME/logs/factoryd.log` and stdout (a detached
  factoryd skips stdout). The engine writes one line per run state change (`run state changed`, with `from` and `to`), step start and end (`step started`, `step ended`, with the step's session ID, model, turns, cost and duration once known), each failed step (`step failed`, error level, with `error`) and each blocked run (`run blocked`, warn level, with `reason`); every line carries `project` (slug), `taskId` and `runId`. `factory start --detach` (`detach.ts`) first refuses as plain
  start does when a live factoryd holds the home, then spawns `process.execPath` with the
  `cli.js` beside the running module (resolved from `import.meta.url`, so restart runs the
  build on disk) and `start`: detached (own session), stdin ignored, stdout and stderr
  appended to `logs/factoryd.out`, environment inherited plus `FACTORY_HOME`,
  `FACTORY_DETACHED=1` and `ASDF_NODEJS_VERSION` (the running node version when unset).
  The child's CLI reads `FACTORY_DETACHED` once, deletes it from `process.env` (so agent
  steps and other processes it spawns never inherit it) and then logs to `factoryd.log`
  only. The parent unrefs the child and polls until `factoryd.json` names the child's pid
  with a port and token and `GET /api/projects` with the bearer answers 200 (each request
  gives up after 2 s, `READY_CHECK_REQUEST_TIMEOUT_MS`, or at the overall deadline if that
  is sooner), then prints pid, version and port. If
  the child exits first, or 60 s pass (`DEFAULT_DETACH_STARTUP_TIMEOUT_MS`; the child is
  then sent SIGTERM), it fails with the last 20 lines of `factoryd.out` and
  `factoryd.log`. `factory restart [--now] [--wait-timeout <duration>]` (`restart.ts`)
  reads `factoryd.json`: with none, or a stale one (reported), it only starts detached
  (`listActiveWork` is not consulted for a home with no live factoryd).
  For a live factoryd, unless `--now`, it opens `state.db` read-only through core's
  `openDatabaseReadOnly` (never creates the file, never migrates, so a newer build on disk
  does not migrate the database under the running daemon) and polls every 2 s with
  `listActiveWork` until no step is in state `running` and no run is in a mid-flight state
  (`RESUMABLE_RUN_STATES`: claimed, worktree, prepare, plan, implement, fix, verify, review, evidence), so a
  run between two steps is not interrupted. It prints the work it waits for (run id, task,
  and step role or `run state <state>`) once and a "still waiting" line each minute; if the
  factoryd it waits on exits meanwhile it says so and goes on to start the new instance; after
  the timeout (default 30m) it fails naming them and mentioning `--now`, leaving factoryd
  running. A missing or unreadable `state.db`, or a schema version outside 1 to this
  build's migration count, fails the restart with a message. A queued run can still start
  between the last check and SIGTERM; it is then interrupted and resumed on the next start,
  as for any shutdown. Then `stopInstance`; if that times out it fails without starting a
  second instance; otherwise it starts detached and prints
  `restarted factoryd: <old version> (pid A) -> <new version> (pid B), port P`. Bad
  arguments (unknown flag, stray positional, invalid duration) fail with one line and
  "run `factory help` for usage". Self-reload (`build-watcher.ts`): `BuildWatcher` records the
  newest mtime under `packages/{daemon,core,web}/dist` (ignoring `.tsbuildinfo`) at start and
  polls every 30 s. A newer mtime logs `newer build on disk` once and marks the build pending; once
  the mtime has stayed unchanged for 10 s (so a half-finished `pnpm -r build` does not trigger
  it), global config `restartOnNewBuild` (default true, read live from config.yml) is true and
  `isIdle(home)` (restart.ts, the same check `factory restart` waits on) says no step runs, it logs
  `restarting onto newer build` and spawns a detached `cli.js restart --wait-timeout 30s`
  (`spawnDetachedCli` in detach.ts, output to `logs/factoryd.out`), which stops this factoryd and
  starts the new build through `runRestart`. Before spawning it runs `cli.js help` of the build on disk
  (`checkBuildStarts`), which loads every module, so a build that does not load is never restarted
  onto (factoryd would stop and nothing would come back up); the failure is logged as an error and
  reported as `build.error` in `/api/factoryd` and in the web notice. One request at a time; a child
  that exits non-zero clears the in-flight flag, logs a warning and sets `build.error`. After either
  failure the next attempt waits 1 min, doubling to 30 min, and a newer build resets the wait. Only
  the CLI `start` path starts the watcher (`watchBuild`), so test daemons never run it. A build
  that loads but fails during startup is covered by a backup: when the watcher starts, factoryd
  copies the dist folders and package.json files of its own build to `<home>/build-backup/`
  (`build-backup.ts`, with links to the repository's dependencies and a `version.txt`; skipped by a
  factoryd running from the backup). If `startDetached` fails after `runRestart` stopped the old
  factoryd, the restart child starts that copy (`startPreviousBuild`), still exits non-zero with
  the failure, and passes the reason in `FACTORY_FALLBACK_REASON`. The factoryd it starts reports it
  as `build.error` and logs a warning; it watches the real repository's dist (`FACTORY_REPO_ROOT`),
  so a later fixed build is picked up (its start check and restart child use the repository's `cli.js`, with the backup marker removed from their environment). The backup is made before the watcher takes its baseline and removed if dist changed while copying. A manual `factory restart` uses the same fallback. Detection is by dist mtime, not git sha: a merge
  without a build changes HEAD but not the running code. Prune
  uses a terminal run's `updated_at` as its end time. `factory reply` (`reply.ts`)
  reads `factoryd.json`, checks that the pid is a live factoryd and that port and
  token are present, then POSTs to `/api/runs/<id>/reply` on 127.0.0.1 with the
  bearer token and an Origin header; on a non-2xx answer it prints the API's error
  message and exits non-zero, otherwise it prints `replied to run <id>; the run resumes`.
- **HTTP API** (`packages/daemon/src/http/`): factoryd starts it after
  `engine.start()` on 127.0.0.1 at config `webPort` (tests pass 0), then rewrites
  `factoryd.json` (mode 0600) with `port` and a fresh random `token` (32 bytes,
  base64url) per start. A browser session secret (32 bytes, base64url) lives in
  `FACTORY_HOME/session-secret` (`http/session-secret.ts`): on first start written to a
  temporary sibling with mode 0600 and hard-linked into place (link fails if the file
  exists, so only one creator wins and a crash cannot leave a partial file), then reused; a file that is readable by group or
  other, unreadable, empty or malformed fails startup with a message instead of being
  replaced. Deleting it and restarting signs every browser out. Every request must have Host `127.0.0.1:<port>` or
  `localhost:<port>` (else 421) and, if it sends Origin, a matching origin (else
  403); methods other than GET and HEAD need Origin (so a POST without Origin gets 403). `/api/*` needs the token as
  `Authorization: Bearer` or in the `factory_token_<port>` cookie (no longer set, still
  accepted), or the session secret in the `factory_session_<port>` cookie, all compared
  in constant time; otherwise 401. `/?token=<t>` with the API token sets
  `factory_session_<port>=<secret>; Max-Age=34560000 (400 days); HttpOnly; SameSite=Strict;
  Path=/` and redirects to `/`, so the browser stays signed in across restarts;
  `factory open [--print]` builds that URL from `factoryd.json`. Browsers do not scope
  cookies by port, so any other local HTTP service on 127.0.0.1 receives the session
  cookie and could replay it to factoryd until `session-secret` is deleted (the per-start
  token cookie had the same exposure, but its value stopped working at the next restart).
  Any other non-`/api` GET or HEAD is the web app (`static.ts`): a regular file
  from `@factory/web`'s `dist/` (option `webDistDir`; default resolved from the
  module path as `../../../web/dist`), else `index.html` so client routes survive a
  reload; containment reuses the evidence route's `openEvidenceFile`; no token is
  needed; `index.html` is `no-cache`, `assets/*` immutable. With no built
  `index.html`, `/` answers 404 `no-web-app`. Each project in `/api/projects` has
  `watcher`: `running` (the `backlog --watch` child is alive), `down` (stopped or in
  restart backoff) or `not-watched` (no watcher, or the project is disabled), from
  `WatcherManager.statusOf(path)` and `ProjectWatcher.childAlive`. Each project also has
  `statuses` (Backlog config order) and `doneStatus` (factory.yml `statusMap.done`),
  from a registry `syncProjects` refills on every sync (empty and null when disabled). Routes, all GET
  except the reply, abort and retry routes (HEAD answered by the GET handler, errors as `{error:{code,message}}`):
  `/api/factoryd` (`{version, build: {pending, detectedAt, autoRestart, restarting}}`),
  `/api/projects`, `/api/projects/:slug/tasks`, `/api/projects/:slug/tasks/:taskId`,
  `/api/runs?project=&state=`, `/api/runs/:id`, `/api/runs/:id/diff`,
  `/api/runs/:id/evidence`, `/api/runs/:id/evidence/<path>`, `/api/events`, and
  `POST /api/runs/:id/reply`, `POST /api/runs/:id/abort` and `POST /api/runs/:id/retry`. The task route also returns `detail` (description, acceptance criteria,
  definition of done, references) read per request by running the backlog CLI
  (`task view`) in the project's main checkout through one `BacklogAdapter` per
  checkout and base branch, with a 10 s timeout (`TASK_DETAIL_TIMEOUT_MS`). When
  that fails, `detail` is null and `detailError` is a short message (project could not
  be loaded, task could not be read, timed out) with the checkout path replaced by
  `<project>`; the rest of the response is unaffected. The run route returns each
  step with `transcriptPath`: for a step whose `sessionId` matches
  `^[A-Za-z0-9-]+$`, the first regular file `<session id>.jsonl` found in any
  folder (sorted by name) under Claude Code's projects folder
  (`$CLAUDE_CONFIG_DIR/projects`, default `~/.claude/projects`), else null. Only
  `readdir` and `stat` are used. A found path is cached (and re-checked with `stat`
  on each use); a miss is cached for 30 s (`TRANSCRIPT_MISS_TTL_MS`).
  `POST /api/runs/:id/reply` takes a JSON body `{"text": string}` (up to 64 KiB,
  `MAX_REPLY_BODY_BYTES`; larger is 413 `payload-too-large`, invalid JSON or a missing
  string `text` is 400 `bad-request`) and calls `RunEngine.reply`. Success returns the
  run detail as `GET /api/runs/:id` does. `ReplyError` codes map to 404 `not-found`,
  400 `empty-reply`, 409 `not-waiting`, 409 `no-open-question` and 503 `stopping`;
  without an engine the route answers 503 `unavailable`. `POST /api/runs/:id/abort` and `.../retry`
  take no body and call `RunEngine.abortRun` and `RunEngine.retryRun` with actor `web`. Only a blocked run
  can be aborted: the run becomes `aborted`, a `decisions` row (kind `abort`, time, comment `aborted by
  <actor>`) is stored and the task gets a comment when the project is available. Retry also queues a fresh
  run for the task in the same transaction. `AbortError` codes map to 404 `not-found`, 409 `not-blocked`
  and 503 `stopping`; abort returns the run detail, retry adds `newRunId`. The web app shows the block
  reason with Abort and Retry buttons (`BlockedActions.tsx`) on the task page and board cards.
  The router has `post()`, and
  `readJsonBody(req, maxBytes)` reads and parses a body. `GET /api/runs/:id` also
  returns `questions`: each with id, stepId, question, askedAt, reply, repliedAt and
  `open` (true when a reply can answer it now), oldest first. `open` comes from the core
  function `replyableQuestions(store, run)`, the same rule `RunEngine.reply` uses: the run
  is `awaiting-human` and the question has no reply and belongs to the latest implement or
  verify step, which is `asked`.
  The diff route runs `diffRun` in the project's main checkout with the run branch
  and a base branch from an injectable resolver (default: `baseBranch` from the
  project's factory.yml via `loadProject`), starting from the run's `baseSha` when
  set so a run already merged into base still shows its changes; a missing main
  checkout gets 409 `project-unavailable`; a run with no branch, or whose
  `refs/heads/<branch>` fails `rev-parse --verify`, gets 409 `branch-missing`
  (`project-unavailable` and `base-branch-missing` are also 409). Evidence lives in
  `FACTORY_HOME/runs/<id>/evidence` (`trustedEvidenceRoot` returns the expected real path, the real path of the factory home joined with `runs/<id>/evidence`, only when the folder is not a symlink and its real path equals it; the listing and file routes use that returned path, so a home reached through a symlink such as macOS /var works, but a symlinked `runs` folder, run folder or evidence folder is refused, including a `runs` folder moved to another disk). The listing walks regular files only (symlinks
  skipped; a missing folder lists nothing), then checks the root again and returns nothing when it became a symlink. A refused root answers the listing with `rootRejected: true` (absent otherwise; the web panel shows a notice) and logs a warning naming the run id; the file route answers a plain 404. Unexpected errors while checking (for example permissions) are logged and count as no evidence. A file request decodes each path
  segment once, rejects NUL and backslash, `realpath`s the target, and serves
  only a regular file whose real path is strictly inside the expected real root, streamed from an open handle, with
  a content type by extension (HTML as text/plain, unknown as octet-stream),
  `X-Content-Type-Options: nosniff` and a `sandbox` CSP. Anything else is 404
  without saying why. `/api/events` is SSE: each committed store change from
  `Store.onChange` becomes an `event: run|step|event` message with JSON data (run:
  id, projectSlug, taskId, state, outcome, updatedAt; step: id, runId, role, state,
  model, costUsd, endedAt; event: id, runId, projectSlug, taskId, with `id:` set to
  the store event id; project: kind, id, slug, sent when a project's warnings,
  `last_error` or `enabled` actually change), filtered by `?project=<slug>` and `?run=<id>`. A heartbeat
  comment goes out every 15 s (`SSE_HEARTBEAT_MS`). Client disconnect or server
  close unsubscribes and ends the stream; `sseClientCount()` reports open streams.
  There is no replay of missed changes on reconnect (`Last-Event-ID` is ignored).
- **Web app** (`packages/web`): React, built by Vite to static files that factoryd
  serves. A small History API router: `/` board (landing page), `/p/<slug>` board
  for one project, `/runs` and `/runs?project=<slug>` runs view,
  `/p/<slug>/t/<id>` the task page (`?run=<run id>` picks a run, `?artifact=<path>`
  opens an evidence file). The board is a kanban
  (`src/lib/kanban.ts`): one lane per project, one column per status from that
  project's Backlog config in config order, plus an "Other status" column when a
  task's status is not listed. Each lane shows the project's warnings (disabled
  with `lastError`, watcher down or not watched, every store warning such as
  `auto-commit` and `main-off-base`). Cards show a priority badge (high and medium
  only), the hold and the open run. Within each column, tasks whose open run waits
  on the human come first under every sort; the rest follow `?sort=` (`backlog`
  default: Backlog ordinal, nulls last; `priority`; `updated`: the task's own
  Backlog updatedAt, then createdAt, then the snapshot time; anything else gives
  the default), task number breaking ties; the Board link keeps the last sort. The column named by the project's `doneStatus` shows every
  task with an open run plus the most recently updated others up to 10
  (`DONE_COLUMN_LIMIT`), with "Show all N". A "Needs you" strip lists runs in
  `awaiting-human` or `blocked` (`NEEDS_HUMAN_STATES` in `src/lib/runs.ts`). The runs view lists runs with
  project, state, current step, elapsed time (ticking each second while active) and
  cost. One event stream on `/api/events` (`src/lib/stream.ts`) applies
  `run` and `step` messages to local state (the step label comes only from the
  run's highest step id), refetches projects on `project` messages, a project's
  tasks on `event` messages, the runs list when a run is unknown or a step reports
  cost, and everything on each open (the first load waits for the first open). It loads
  `/api/factoryd` on each open and applies `factoryd` stream messages (pushed when the build
  watcher's status changes); while a newer build is pending, a `role="status"` notice
  (`build-notice`) under the topbar says factoryd will restart when no step is running, or
  that auto-restart is off and to run `factory restart`. A failed status load shows no banner.
  When the browser closes the stream for good (a 401, for example after the session
  secret was deleted and factoryd restarted) a banner says to run `factory open` and a new stream is tried
  after 2 s, doubling to 30 s. `RequestSequence` drops fetch responses older than
  the latest request for the same resource. Task cards sort by task number.
  Fetches use the cookie. `proxy.ts` gives `vite dev` an `/api` proxy to the
  factoryd in `$FACTORY_HOME/factoryd.json`: it rereads the file per request (the
  port is fixed at start; a change is only warned about), adds the bearer token and
  sets Host and Origin to `127.0.0.1:<port>` only when the request's Origin is
  absent or the dev server's own (another Origin gets 403, an unreadable file
  502); without the file at start the proxy is off.

  The task page (`TaskPage.tsx`, keyed by project and task so state does not carry
  over between tasks) has these sections in order: Run (number within the task with the global run id, state, outcome,
  branch, time, cost, and a list of the task's runs when there are several),
  Questions (only when the shown run has any), Evidence
  (or Artifact when `?artifact=` is set), Diff, task detail (description, acceptance
  criteria, definition of done, references; or the `detailError` text), Steps and
  Decisions. Questions (`QuestionList` in `TaskParts.tsx`, from the run response's
  `questions`) lists each question as plain text with its asked time, then either the
  reply with its time, or for an `open` question "Waiting for your reply", or for
  any other unanswered question "Not answered (run <state>)". The whole section is a
  callout (`admonition` classes in `styles.css`, colours as CSS variables;
  `role="region"` labelled by its title): an `h3.admonition-title`
  ("Question from the agent" or "Questions from the agent", `tabIndex=-1` so focus can
  land on it), a polite `role="status"` live region, a tinted box with a thick
  left border, amber (`admonition-attention`) while any question is open and blue
  (`admonition-info`) once all are answered or the run is no longer waiting. While the
  run is `awaiting-human` with an open question, the callout also holds one reply form
  (`ReplyForm` in `ReplyForm.tsx`): a textarea labelled "Your reply" and a Send button,
  disabled while the text is blank, sending, or longer than the server's body limit
  (`MAX_REPLY_BODY_BYTES`, 64 KB, duplicated in `ReplyForm.tsx` from `api-routes.ts` and
  measured as the UTF-8 length of `JSON.stringify({text})`; over it, a "Reply is too long"
  message shows). Ctrl/Cmd+Enter also sends, ignoring key auto-repeat. It calls
  `postReply` in `lib/api.ts` (`POST /api/runs/:id/reply`, cookie credentials). On success
  the box clears, the callout's live region says "Reply sent." and focus moves to the
  callout title, and `TaskPage` calls `reload()` from `useLoaded` to refetch the shown
  run, but only when the reply's run id is still the shown run (read through a ref);
  `ReplyForm` skips `onReplied` once unmounted, so a reply resolving after a run switch
  changes nothing. On failure the text stays, the textarea takes focus with
  `aria-invalid` and `aria-describedby` pointing at the error, and a message chosen by
  the `ApiError` code appears (`no-open-question`, `not-waiting`, `stopping`,
  `payload-too-large`, 401 sign-in guidance, else the server's message). The textarea
  border uses `--control-border` (at least 3:1 on white and both callout backgrounds). Below the form, "Or from a terminal:" shows `factory reply <run id> -` (the
  answer is read from stdin, so the shell never expands it) with a Copy button (same
  clipboard helper as the transcript path) and the hint "Run it, type your answer, then
  press Ctrl-D.". The section renders only
  when the loaded run response is for the shown run (`shownRunQuestions` in
  `TaskPage.tsx`), and the command uses the loaded run's id. It
  needs no extra live-update code: the run response refetches whenever the task's
  run state or `updatedAt` changes, and asking or replying moves the run state.
  The shown run is the `?run=` one when it belongs to the task, else the
  run with the highest run number; no runs shows "No runs yet.". Run time is
  "Elapsed" (now minus run creation) while a step is `running`; otherwise "Run time":
  the server's figure for a finished run, or the latest step end minus creation for
  an active run between steps.

  Evidence: `evidence.md` (when listed) is fetched and rendered with `marked` (GFM)
  then `DOMPurify` (`lib/evidence.ts`), followed by the list of all evidence files,
  images inline. Forbidden tags: form, input, button, textarea, select, video, audio,
  source, track, area, map. Forbidden attributes: style, srcset, poster, download,
  action, background, cite. Only `http` and `https` links survive, opened in a new
  tab with `rel="noopener noreferrer"`; every other known scheme (javascript, data,
  file, mailto and so on) loses its target, and images may not be external. A relative
  link or image is resolved against the evidence root (one URL-decode, no backslash,
  NUL or leading slash, no `..` above the root) and loses its target if it escapes;
  a link to a text artifact (`.txt .log .md .patch .diff .json .yaml .yml .csv .ts
  .js .sh`) goes to the in-app viewer `?artifact=<path>`, any other file to
  `/api/runs/<id>/evidence/<path>`. The viewer (`ArtifactViewer.tsx`) fetches the file
  as text and shows the first 200,000 characters as plain text, with a link to the raw file; the `?artifact=` value is validated with the
  same path resolution and an invalid one shows "Not an evidence file".

  Diff (`DiffView.tsx`, `lib/diff.ts`): the unified text is split at each
  `diff --git ` line and the blocks are paired by position with the server's `files`
  list, which supplies paths, status and counts; a git typechange entry is paired too.
  When the counts differ, paths and status are read from the block's own headers and
  a warning says so. A file with more than 400 diff lines (`AUTO_COLLAPSE_LINES`)
  starts collapsed, and a collapsed file renders no rows until opened. A file list at
  the top links to each file; a 409 from the route shows a readable message per code.

  Steps: a table of ordinal, role, state, model, session id, start, duration, turns,
  cost and exit. When a step has a `transcriptPath` the session cell adds a
  `file://` link and a Copy path button, because a browser blocks a link from an
  http page to a `file://` URL; the button copies the path to the clipboard.
  Decisions lists kind, comment and time.

  Live updates use the shared stream state: the task refetches when a run of the task
  is added or changes state (the fetch runs the backlog CLI on the server, so step and
  cost messages do not trigger it); the run response refetches on any change to the
  task's runs; evidence and diff reload on the shown run's state plus its highest
  step id. A reload keeps the old content on screen, and when it fails an inline
  notice ("Could not refresh ...") appears in the page, the evidence panel and the
  diff view.
- **Watcher and trigger** (`watcher/`): one `ProjectWatcher` per project runs
  `backlog task list --json --watch` in the main checkout. Each emission is a full
  pretty-printed JSON document (not NDJSON), split by brace depth. The child restarts
  with backoff (500 ms doubling to 30 s); the reason goes to `projects.last_error`.
  `applyTaskList` runs in one store transaction (the store's `transaction()` joins an
  open one): diff against `task_snapshots` into `task.created`, `task.removed`,
  `task.statusChanged`, `task.assigneeChanged` events (keyed by id, so a title rename
  is not a create/remove), snapshot update, then trigger evaluation. A run is queued
  (`createRun`, state `queued`, event `trigger.queued`) when a task has the trigger
  assignee, is in the trigger status, has no open run, all dependencies (from the
  list's `dependencies` field) are in the done status, the main checkout is on base,
  and either the task never had a run, newly entered the trigger state against the
  stored snapshot, or carries a pending hold. Otherwise it records a per-task hold
  (`unmet-dependencies`, `active-without-run`, `main-off-base`) in `task_holds`, and
  `main-off-base` also sets a project warning in `project_warnings`; the base check
  repeats every 5 s. Factory's own edits cannot re-trigger because the run exists
  before any claim edit and later states are not the trigger status; factory must
  never move a task back into the trigger status itself.
- **Project sync** (`packages/daemon/src/projects-sync.ts`): at start and on every
  `config.yml` change factoryd loads each listed project; valid ones go to the
  `WatcherManager` (upserted and enabled), invalid ones are stored disabled with
  their errors in `last_error` (and their `auto-commit` warning cleared). Valid
  projects with Backlog `auto_commit: true` get an `auto-commit` project warning.
  Store rows whose path is no longer in `config.yml` are set disabled. Shutdown
  stops all watchers. A change to a project's own `factory.yml` or Backlog config
  (including `auto_commit`) is picked up only on the next `config.yml` change or
  restart.
- **Dev server** (`devserver/`): `startDevServer({start, url, cwd, env, logPath,
  readyTimeoutMs?, pollIntervalMs?, stopGraceMs?})` allocates a free 127.0.0.1 port
  (bind port 0, read, close), substitutes `{port}` with `substitutePort`, and spawns
  the start command with `shell: true, detached: true` so it leads its own process
  group; stdout and stderr are appended to `logPath`. Ready means `fetch(url)`
  answers with a status below 500 (polled every 250 ms, 2 s per request, 60 s
  default timeout). An exit before readiness rejects at once with
  `DevServerEarlyExitError` (exit code, signal, log path); a timeout rejects with
  `DevServerTimeoutError`; both stop the group first. `stop()` is memoized: SIGTERM
  to the group only while the leader is unreaped, then after a 5 s grace SIGKILL to
  the group if any member remains. There is no retry if the server loses the port
  race after allocation. The verify step starts it (see Engine).
- **MCP discovery** (`mcp/`): `discoverMcpServers({projectPath, homeDir?})` reads server
  definitions by name, read only, from the user's `~/.claude.json` (top-level `mcpServers`,
  then `projects[<main checkout path>].mcpServers`, tried under the path as given and its
  realpath) and the project's `.mcp.json` (`mcpServers`); the project wins a name clash. It
  converts them to the SDK's stdio, sse and http shapes and ignores a definition with no
  command or url; a file that exists but is not valid JSON throws `McpDiscoveryError`. Order on a name clash: project `.mcp.json`, then the user's per-project
  entry, then the user's top level. `discoverMcpServers` returns `{servers, invalid}`: a definition
  that cannot be used is in `invalid` with its reason and still shadows lower sources, and the block
  reason says "defined but invalid (<reason>)" instead of "not found".
  `selectMcpServers(discovered, policy)` applies a step's `allow` (`"*"` is every
  discovered server) and `deny`, and lists allowed names nothing defines as `missing`. The
  engine only runs discovery for a step whose policy has a non-empty `allow`. `homeDir`
  defaults to the home of the running process (`RunEngineOptions.homeDir` overrides it).
  Factory never writes either file.
- **Guard** (`guard/`): used by the implement and verify steps.
  `checkBacklogUntouched({worktreePath, baseRef, backlogDir})` (backlogDir relative to
  the worktree, baseRef the run's fork point) collects paths under the backlog folder
  that differ from base (`git diff --name-only <base>` plus untracked files); if any,
  it removes agent-added files, restores the folder to base in index and working tree,
  cleans untracked files there, and when HEAD itself differed makes a revert commit
  (author `factory <factory@localhost>`, `--no-verify`, message
  `factory: revert agent changes under the backlog folder`). Returns `{clean:true}` or
  `{clean:false, paths, reverted, revertCommitCreated}`; ignored files are untouched.
  `buildGuardHook({worktreePath, backlogDir})` returns a PreToolUse matcher for
  `Write|Edit|MultiEdit|NotebookEdit|Bash`: file tools are denied when the realpath'd
  target (nearest existing ancestor for new files) is outside the worktree, inside
  its backlog folder, or unreadable; Bash is denied when a quote-aware split of the
  command finds a simple command `git ... push` (skipping env assignments, common
  prefixes like sudo/env/xargs, git global options, and recursing into `sh -c`).
  Aliases, scripts, eval and expansions are not seen, so the hook is an early warning
  and the post-step check is the real guard. With `verifyEvidenceDir` the hook is in verify
  mode: file tools are denied everywhere except inside that folder (realpath'd, so a
  symlink out of it is denied), and the worktree gets no file-tool writes at all.
  `snapshotWorktree(path)` (plain JSON) also records the branch ref HEAD names, the flag and content hash of tracked files
  `git ls-files -v` marks other than ordinary (assume-unchanged, skip-worktree), and hashes of the shared git
  dir's `info/exclude` and `hooks`; status runs with `--ignore-submodules=none`. It records HEAD plus, for every path `git status --porcelain -z
  --untracked-files=all` lists (tracked changes and untracked, non-ignored files), its status
  code and a content hash; `worktreeChanges(path, before, after)` returns the sorted paths
  that differ (also the paths of commits made in between, or a note when HEAD moved without
  a path change). Git-ignored output (node_modules, dist) is not part of it. `buildPromptHeader` appends
  `FACTORY_TASK_OWNERSHIP_NOTICE` (factory owns status and notes; do not run writing
  backlog commands or edit the backlog folder) to every step prompt.
- **Engine** (`engine/`): `RunEngine({store, runner, factoryHome, factoryVersion,
  resolveProject, budgets, models})` with `start()`, `stop()` (aborts the running session through
  `SessionRunInput.signal`, leaves that step `interrupted` and the run resumable, and
  starts no further step), `kick()`, `drain()` and
  `processNext()`. One run at a time: a run mid-flight (`claimed`, `worktree`,
  `prepare`, `implement`, `verify`, `evidence`) is resumed before the oldest `queued` one. Each step writes the run
  state (`run.stateChanged` event) and a `running` step row in one transaction
  before acting, then marks the step `done` or `failed`. Steps: `claim` (task to the
  `active` status, comment `executor: factory <version>` / `run: <id>` /
  `starting: worktree`, author `factory`), `worktree` (`createRunWorktree`, stores
  branch, path and baseSha; skipped if the run already has a path), `prepare`
  (copies each `worktree.copyFiles` entry from the main checkout to the same path in
  the worktree, blocking on a missing entry or one that resolves outside the checkout;
  then runs each `worktree.setup` command in order with `shell`, its own process group
  and the session env allowlist plus `worktree.envAllow`, output with header and
  exit/duration footer in `<home>/runs/<run id>/prepare/NN-setup.log`; a non-zero exit
  or the 15 min per-command timeout blocks the run, naming the command and the log
  path relative to the factory home; event `run.prepareFinished`; a crash mid-setup
  reruns the whole prepare), `implement` (prompt `Implement <id>: <title>` with
  description, acceptance criteria, definition of done and references sections, the
  task-ownership line, commit at checkpoints without pushing, and the approved plan from the run's
  latest done plan step as the first block after the title: its context list first (each path with its
  reason, an instruction to read them before anything else, a `(missing from the worktree)` mark on
  paths `missingContextPaths` finds absent when the session starts, or the plan's
  `contextEmptyReason` when the list is empty), then the implementation plan and the
  verification plan, then the instruction to call `ask_operator` before departing
  materially from the plan. A run without a stored plan output gets a note saying so. The
  implement session is a fresh session (decision-1) and no longer writes or returns a
  verification plan; the task's own Implementation Plan field is not repeated in the prompt,
  because plan approval already wrote the approved plan into it. The stored context holds no rejected paths, so the prompt never lists them. Missing context paths are also
  appended to the task notes once, when the session starts fresh (not on a resume),
  the run's evidence folder (`<home>/runs/<run id>/evidence`, created before the step;
  the agent writes to it from the shell with `tee`, because the guard denies file tools
  outside the worktree) and a request for the structured summary
  `{changed, verified, left, evidence}` passed as `outputSchema` (the fix schema is the same); limits from
  project budgets over global ones, `maxBudgetUsd` = perRunUsd minus cost recorded so
  far; `extraEnvAllow` = `worktree.envAllow`; `preToolUseHooks` = the guard hook for
  the worktree and the project's `backlogDir`; `extraMcpServers` from `steps.implement.mcp`,
  none by default). The ask, reply and resume logic is one helper (`runAskableStep`)
  parameterised by role, used by implement and verify. After a successful session, inside
  the implement step: `checkBacklogUntouched` against the merge base of HEAD and the target branch (`backlogBaseRef`; falls back to the run's baseSha), so backlog changes merged in from the target are not agent edits; reverted
  changes record `run.backlogReverted` and a task comment listing the paths, and the
  run continues; changes that could not be reverted block it. Then the notes get
  `Session <id>:` with `Changed/Verified/Left/Evidence` lines. Implement writes nothing to the task's
  Implementation Plan field; that field gets the approved plan at plan approval
  (`BacklogAdapter.mergePlan`, write op `merge-plan {taskId, runId, text}`): when the
  write is applied, under the checkout mutex and also when replayed from the held-write
  queue, it reads the task and `mergeRunPlan` (`backlog/plan.ts`) stores the plan as the
  heading `## Run <id> verification plan`, the body, then the end marker line
  `<!-- factory:end run <id> plan -->`, including the first run's. The read, merge and
  write are repeated on every lock-collision retry, so an operator edit made meanwhile is
  kept. A section for the same run id is the heading through its end marker, and only
  the text between those two lines is replaced; headings and `#` lines inside code fences
  do not matter. A section written without an end marker (older builds) ends at the next
  `## Run <n> verification plan` heading outside code fences, or at the end of the text;
  replacing it adds the marker. Otherwise a section is appended. A held merge whose task
  cannot be read (missing, archived, invalid view) is logged and dropped so it does not
  block the writes behind it. Text outside run sections
  is the operator's and is kept unchanged. `setPlan` (full replacement) still exists on the adapter but the
  engine does not use it. A missing-summary note carries the result text instead of the
  summary lines (a failed notes write is logged). The interrupted-step note tells the agent to
  run `git status` and to check for evidence files it already saved. The guard check runs only after
  a successful session, so a blocked run's branch can still carry task-file edits.
  A finished implement that asked nothing runs the `verify` step (run state `verify`, an agent
  session in the worktree; role `verify`, model `models.verify` or the implement model, the
  same limits as implement). Before the session: `steps.verify.mcp` servers are resolved (an
  allowed name that is not found blocks the step with `MCP server "<name>" allowed for the
  verify step was not found in .mcp.json or ~/.claude.json`), the worktree is snapshotted and,
  when `verify.app.start` is set, the dev server starts on a free port with the child env
  allowlist (`worktree.envAllow` added), logging to `dev-server.log` in the evidence folder; a
  failure to start or become ready blocks the run (an engine stop during startup interrupts the
  step). The prompt (`buildVerifyPrompt`) has the task title, description, numbered acceptance
  criteria and DoD (the numbers the evidence step stores), the approved verification plan from the plan step's stored output (a note when the run has none), the diff against `baseSha` (capped at
  `VERIFY_DIFF_MAX_CHARS`, with a note when cut), the app URL, `verify.app.instructions`, the
  `verify.tests` command with the instruction to rerun it and report `testRun`, the evidence
  folder as the only place file tools may write (guard verify mode), the reserved names, the
  ask instruction, the three jobs, and the instruction to work out how to exercise the app from
  the repo's guidance, and to set `driveGuidance.found` false when it gives no documented way to drive the real app. The
  structured output is `verifyReportSchema`: write-up, `driveGuidance {found, source}`, criteria and checks (each with a
  status of pass, fail, not met, not reported, not applicable, flaky, reason wrong or qualified pass with a non-blank `qualifier`, the last written as a union on `status` so the SDK enforces it during the session,
  a method of observed, test, read or none, a quoted `proof`, `artifacts`, `diffHunks` {path, startLine, endLine} and a note),
  `walkthrough` (per scenario, steps each with exactly one of `frame` and `notObserved`; used when the plan has no step shoulds), `stepVerdicts` (one entry per plan step should id listed in the prompt, each with exactly one of `frame` and `notObserved`; the page's walkthrough is rebuilt from them in plan order, a step with no entry showing as not reported), `decisions` (severity red,
  yellow or green, text, optional requirement) and an optional `testRun
  {command, exitCode, transcript}`. Before the session (before the dev server starts) `checkDriveGuidance`
  (`engine/drive-guidance.ts`) blocks the run with `VERIFY_BLOCK.noDriveGuidance` when the worktree has no
  `verify.app.instructions`, no non-empty `.claude/skills/<name>/SKILL.md` and no non-empty CLAUDE.md or AGENTS.md. After the session, in the step: the worktree is compared
  with the run's baseline snapshot (taken after the dev server is ready by the first verify attempt and stored as
  the event `run.verifyBaseline`, then reused by every later attempt, except that when factory's own backlog revert commit is the only change, `adoptFactoryCommits` stores a newer baseline at the new HEAD; the comparison also runs when the session
  fails, hits a limit or returns no valid report, and its paths are added to that reason; any change blocks the run, listing up to 20 paths; the check runs before the
  backlog revert so the revert cannot hide it), `checkBacklogUntouched` runs as after implement,
  a result without a valid structured report blocks the run, the valid report is saved on the
  step (`saveStepOutput`), a report with `driveGuidance.found` false blocks the run (`VERIFY_BLOCK.agentFoundNoGuidance`), and when `verify.tests` is set a missing `testRun`, a non-zero exit
  code, a `testRun.command` that differs from `verify.tests` (after trimming), or a transcript that is
  not a real file inside the evidence folder (`checkArtifact`), is empty, was last written before the
  first verify attempt started, or is `dev-server.log` or `verification-plan.md`, blocks the run. In verify
  mode the guard hook also denies writes to `verification-plan.md`. The dev server is stopped in a `finally` and on engine stop. When verify
  blocks, the evidence step does not run. On a resumed session after a reply the dev server is
  started again and the reply prompt says its URL changed. After verify the `review` step runs
  (`RunEngine.review`, run state `review`, role `review`, model `models.review`; no question
  server, so it cannot ask; it is not an askable step). It is a session in the worktree with
  `tools: REVIEW_TOOLS` (Read, Grep, Glob; the SDK `tools` option removes every other built-in),
  `mcpServers: {}` and no guard hook, so it cannot change the worktree; the same worktree
  comparison as verify (against the stored, possibly adopted, baseline) still blocks the run if it did. The
  prompt (`buildReviewPrompt` in `engine/review.ts`) has the task, numbered acceptance criteria and
  DoD, the approved verification plan from the plan step's stored output (a note when the run has none), the verify
  results (`formatVerifyResults`: write-up capped at `REVIEW_VERIFY_WRITEUP_MAX_CHARS`, per-item
  results, checks, test rerun), the diff against `baseSha` (capped like verify's), and five jobs:
  check the diff against the task for gaps only (no verdict per criterion; disagreements with verify are stated), check CLAUDE.md and AGENTS.md, call out unrequested changes,
  note what the plan missed, look for bugs. Output is `reviewReportSchema` `{problems, decisions, review (markdown),
  summary}` (problems, each with `next`, and decisions in the evidence page's shape; both default to empty, and `storedReviewReportSchema` reads reports stored with `blocking` and without `next`); it is saved on the step (`saveStepOutput`) and `formatReviewNotes`
  appends `Review of run N by <model>: blocks merging | nothing blocks merging` plus the summary to
  the task notes. A failed session, a limit, a missing or invalid report or a changed worktree
  blocks the run; a done review step is never rerun, an interrupted one reruns with the
  interruption note (at most `MAX_STEP_ATTEMPTS` steps). "Blocks merging" means an open red problem the review raised exists in the run's statements (`RunEngine.reviewBlocks`), whoever it is addressed to (factory's and verify's own problems are not counted; the merge message also ignores the operator's "approved while open" verdicts); the notes line is written after the step's rows commit. A review stored with its own `blocking` flag uses that flag.
  Then the `evidence` step runs (run state `evidence`, plain
  code, no session; `RunEngineOptions.webPort` is a function because the HTTP server binds
  after the engine is built). It (1) empties and refills `<evidence>/factory/` with
  `git-log.txt` (`git log --oneline <base>..HEAD`), `diffstat.txt`, `git-status.txt` and a copy of the prepare logs
  (a symlink planted at `factory/` or `evidence.md` is removed, never written through; an
  evidence folder that is itself a symlink, or sits below one, blocks the run); (2) reads the
  newest finished `verify` step's `output` (`verifyReportSchema`, read back with
  `storedVerifyReportSchema`; a `testRun` is shown in `evidence.md` under "Test rerun"), checks each cited artifact (relative, real path
  inside the evidence folder, regular file) and each cited diff hunk (`checkDiffHunk` in `engine/diff-hunks.ts`: plain
  repo-relative path, file exists at HEAD, cited lines include a line changed in `git diff -U0 <base> HEAD`), drops bad ones with the reason in the note and turns
  a pass or qualified pass with neither a valid artifact nor a valid hunk into a fail. Only pass, qualified pass and not applicable are stored as `pass`;
  the status (when not plain pass or fail), method and a proof excerpt (cut at 500 characters) are appended to the stored note. Frames of the walkthrough
  are checked like artifacts (`checkWalkthrough`; a bad one becomes Not observed) and `evidence.md` gets "Decisions the agent made" and "Walkthrough" sections. It also adds a fail "no result reported" for every
  acceptance criterion and DoD item the report omits (matched by kind and 1-based number, text
  taken from the task at that moment); (3) replaces the run's `evidence_results` rows; (3b) in the same transaction that marks the step done, writes the problems and verdicts factory derives itself as `statements` rows (`factoryRows` in `engine/statements.ts`: the weak, failed and rejected-proof problems from `deriveProblems`, unobserved scenarios, the base comparison, and a failing verdict on a task item whose claimed pass lost its proof), authored `factory` with the evidence step as `step_id`; the verify step writes the shoulds (once per run, before its first attempt, from the task and factory's own four checks) and its report's rows, and the review step its problems and choices, each in the transaction that marks the step done (`RunEngine.step` takes a `record` callback); (4) writes
  `evidence.md` (facts, write-up, results table, links to captured files; all links relative to
  the evidence folder); (5) appends `Evidence for run N: x pass, y fail` plus the failing items and
  `http://127.0.0.1:<port>/p/<slug>/t/<task>?run=<id>` to the task notes (once per run, recorded by the event `run.evidenceNotesWritten`; a failed write is
  logged); (6) sets the task to `review`, then the run goes to `awaiting-human`. An error blocks the
  run as step `evidence` and leaves the task `active`. GET /api/runs/:id returns the rows as
  `evidenceResults`. The engine writes only `active` and `review`, never the ready status. A thrown
  error, a factory or SDK limit, an error result, a spent budget or an unavailable
  project moves the run to `blocked` (`runs.outcome`, `run.blocked` event) and
  comments `blocked: <step>` / `reason: ...` on the task (a failed comment write is
  logged). On pickup, steps left `running` become `interrupted`; an interrupted
  implement is rerun resuming its session id with a note to check `git status`, up to
  3 implement rows, then blocked; a done implement is never rerun (only the hand-off
  is repeated). Gap: a crash inside `createRunWorktree` before the path is saved
  makes the rerun fail on the existing branch and block. Started by factoryd (see below).
  Operator questions: `runAgentStep` runs every agent step (implement and verify) with
  `mcpServers` holding an in-process MCP server named `factory` (`operator-question.ts`)
  whose one tool, `ask_operator` (argument `question`; the server is created with
  `alwaysLoad: true`, so the tool is in the first prompt and not deferred behind
  tool search), stores the text in a per-step
  collector and answers that the question was recorded and the agent should end its
  turn. Implement, fix and verify sessions also get a second tool on that server, `save_check` (arguments `command`, `log`): it runs the command in the step's worktree through `runSetupCommand` and writes the log in the evidence folder as `$ command`, the output and `[exit code: N]`, so an empty log still proves the command ran (`check-log.ts`; verify refuses to overwrite an existing file, and the base-tests session must name logs with the `base-` prefix). The step prompt also tells the agent to ask rather than guess, narrow scope
  or substitute an easier task. After the session, the collected questions are
  written to `questions`. If there are any, the step ends `asked` (not `done`), the run goes to
  `awaiting-human` first and then the task gets a comment (a failed comment write is
  logged only, so the run is already replyable while the backlog CLI runs). The comment is `executor: factory` / `run: <id>` / `question: <text>` (several
  questions in one turn: `questions:` and a numbered list), the task status stays
  `active` and no `Session` notes are written. A
  structured-output failure (`error_max_structured_output_retries`, no limit hit)
  after asking still counts as asked; a real limit or error blocks the run with the
  questions listed in the blocked reason (`unanswered questions:`). When the session
  is aborted after asking, the questions are kept, and the next pickup turns the
  interrupted step into `asked` and writes the question comment once. A step still
  `asked` with no reply is not rerun; the run stays `awaiting-human`.
  `RunEngine.reply(runId, text)` throws `ReplyError` with a code: `not-found`,
  `empty-reply` (blank text), `not-waiting` (run not `awaiting-human`),
  `no-open-question` (the latest plan, implement, fix or verify step is not `asked`, or has no unanswered
  question) and `stopping` (the engine is shutting down). Otherwise, in one
  transaction, it stores the same reply on every open question of that latest asked
  step (`replyTarget`), sets the run state to that step's (`implement` or `verify`) and appends a `run.replied`
  event; then it comments `executor: factory` / `run: <id>` / `reply: <text>` on the
  task (a failed write is logged) and calls `kick()`. The next attempt of that step resumes
  the asking session id with the prompt `The operator replied to your question:`
  followed by the reply. A step interrupted after a reply is rerun with
  the git-status note and the same reply again. The 3-attempt cap counts rows of that role
  since the last `asked` step. `kick()` during an active drain sets a pending
  flag, so the drain runs again before it ends and a reply sent mid-drain is not lost.
  `EngineProject` carries `backlogDir` (from `LoadedProject.backlogDir`: the
  `backlog_directory` setting, otherwise `backlog` or `.backlog` by where the config
  was found).
- **Docs fixture** (`packages/daemon/src/fixture.ts`, CLI `fixture-cli.ts`, tested in `fixture.test.ts`): not part of factoryd's
  runtime. `export` copies a scratch home's runs (rows and evidence files, machine paths replaced by placeholders) into a
  folder; `load` inserts them into another scratch home's store while no daemon runs, and refuses `~/.factory`. Used only by
  the verify-factory screenshot scripts (design section 9.1).
- **Engine host** (`packages/daemon/src/engine-host.ts`): factoryd startup order is
  instance file, store, global config, `createEngine`, orphan cleanup, project sync,
  HTTP server (a taken port fails startup here, before any run work) and factoryd.json
  rewrite with port and token, `engine.start()` (resumes mid-flight runs, then queued ones), config watcher. The
  engine gets an `SdkSessionRunner`, the global budgets and models read once at start
  (schema defaults if config.yml is invalid; a later config.yml change needs a
  restart), and a `resolveProject` that reloads the project from its main checkout
  on every resolve (so a factory.yml edit applies from the next step) and keeps one
  `BacklogAdapter` per checkout and base branch. The watcher manager's `onApplied`
  kicks the engine whenever a sync queued runs. On shutdown, running steps are marked
  interrupted, then the registry runs `engine.stop()` alongside the other callbacks
  (10 s limit) before the store closes. After a SIGKILL instead, the next start's
  orphan cleanup stops the recorded claude child and the engine turns the `running`
  step into `interrupted` and resumes it; each resume uses one of the 3 implement
  attempts.
- **Live behaviour** (TASK-27, 2026-11-28, scratch repo): factoryd took four tasks
  from Up Next to Pending Review unattended (Haiku and Sonnet), each with commits on
  its run branch and the session summary in the notes. After a SIGKILL mid-implement
  the restart stops a still-live claude child (`orphan check ... terminated`) or logs
  it `gone` if it already exited on its own, and resumes the same session with the
  git status note. The cost of a killed step is not recorded (its `cost_usd` stays
  null), so the run budget undercounts after a kill; interrupted steps keep their
  child pid and are re-checked (logged `gone`) on every start.
- **Live behaviour** (TASK-33, 2026-11-30, scratch repo, Haiku): the agent loaded the
  `ask_operator` tool through ToolSearch, asked its question, and emitted a structured
  summary whose `left` said it was waiting; the run stayed in `awaiting-human`.
  `factory reply` resumed the same session id and the run reached Pending Review with
  the operator's wording in the result. A run cost about $0.09 to $0.13. factoryd
  started from a directory without a `.tool-versions` file needs `ASDF_NODEJS_VERSION`
  set, or the backlog watcher fails with "No version is set for command backlog".

**Failing tests compared with base** (TASK-82.2): when `verify.tests` is set and the verify
report's `testRun.exitCode` is not 0, `RunEngine.recordVerifyOutcome` needs
`testRun.failures` (each name must appear in the transcript), then
`compareFailuresWithBase` makes a detached worktree at `run.baseSha`
(`addDetachedWorktree`, under `runs/<id>/base-worktree`), runs the project's setup commands
there and starts a small `base-tests` agent session (prompt in `base-tests.ts`, guard in
verify mode, `save_check` tool, no run-worktree access) that works out how to run those
tests and reports which still fail. `classifyFailures` marks each "already failing on
base", "new" or "not checked on base" (a test the agent did not report); the result is the
output of a `base-tests` step row and a "Test failures compared with base" section of
evidence.md. The run continues when every failure already fails on base; otherwise
`startVerifyFixRound` (TASK-85) starts a fix round with the new failures, or blocks naming them when no automatic round remains. Check results whose only cited logs are empty fail with
"not reported" (`judge` in `evidence.ts`).

The read-only GET /api/runs/:id/statements route returns all stored rows with the current state derived from Evidence-eligible attempts. The task page links by run and statement. The inspector does not reconstruct historical prompts.

## Spec Review preview and cost accounting

Plan traces entry points before proposing scope. A planning question parks the run until replied to. Each new plan stores an operator summary and the answered planning questions as of that version. Send-back carries those answers forward. Implement receives the approved summary and planning history. Saved plans without summaries still open with their technical contents expanded. Review receives the current round's evidence directory.

Step cost on disk is the SDK snapshot. Store reads attribute only increases over previous snapshots in the same run and session. Budget checks and displayed step costs use those increases. Unidentified steps count independently.
