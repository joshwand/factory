# Repo structure

pnpm workspace (`pnpm-workspace.yaml` globs `packages/*` only). ESM throughout.

- `tsconfig.base.json`: strict shared compiler options. `tsconfig.node.json`
  extends it with NodeNext resolution and Node types; core and daemon extend that.
- `packages/core` (`@factory/core`): builds with tsc to `dist/`;
  `tsconfig.typecheck.json` includes tests, the build config excludes them.
  Modules under `src/`, each re-exported from `src/index.ts`:
  - `util/keyed-mutex.ts`: `KeyedMutex` and the process-wide `mainCheckoutMutex`.
  - `config/`: factory home, global config and per-project `factory.yml` schemas
    (zod), Backlog.md config discovery and status-map validation.
  - `store/`: SQLite (`node:sqlite`) migrations and the `Store` repository class.
    `sqlite.ts` loads `node:sqlite` through `createRequire` with `process.emitWarning`
    wrapped for that one call, so its ExperimentalWarning is dropped; import
    `DatabaseSync` from there, not from `node:sqlite` (type imports are fine).
    `readonly.ts`: `openDatabaseReadOnly` (no create, no migrate, schema version check)
    and `listActiveWork` (running steps and mid-flight runs), used by `factory restart`.
  - `git/`: run worktrees (an existing run branch is reused, see `createRunWorktree`), diff against merge base, merge in a temporary worktree
    with fast-forward of the main checkout, removal and prune.
    `git/sync.ts` merges the run's target branch (base or feature branch) into a run worktree and reads merge state (conflicts, markers). `finishFeatureBranch` in `git/worktrees.ts` deletes or keeps a parent's feature branch after its merge.
  - `backlog/`: Backlog.md CLI adapter with lock retry and held writes.
  - `runner/`: Agent SDK session runner.
  - `engine/`: run state machine (`RunEngine`), runs processed concurrently under the global and per-project limits (selection and queue order in `scheduling.ts`, each run in an `AsyncLocalStorage` scope that holds its abort controller); `operator-question.ts`
    builds the in-process `factory` MCP server with the `ask_operator` tool.
  - `watcher/`: backlog `--watch` per project, task diffing, run trigger.
  - `guard/`: agent guardrails (PreToolUse deny hook with a verify mode that limits file tools to the
    evidence folder, post-step backlog-folder check, worktree snapshot and comparison for the verify
    step, prompt notice).
  - `mcp/`: discovery of MCP server definitions by name from the project's `.mcp.json` and the user's
    `~/.claude.json` (read only), and the per-step allow and deny selection.
  - `devserver/`: per-run port allocation and dev server process-group lifecycle.
  - `engine/test-run.ts` (factory's own run of `verify.tests`: runner, result type and reuse check; tests in `test-run.test.ts` and the test run block of `engine/engine.test.ts`), `engine/check-log.ts` (the `save_check` command runner and log parser) and `engine/base-tests.ts` (the base-commit test comparison: report schema, prompt, classification, evidence section; tests in `check-log.test.ts` and `base-tests.test.ts`); `engine/evidence.ts` (evidence step helpers: artifact checks, results, evidence.md rendering, notes
    summary) with `engine/evidence-page.ts` (pure merge of verify and review output into the page's problems (`deriveProblems` is the part factory derives itself, reused for statement rows), decisions, scorecard, check-after-merge list and coverage rows; tests in `evidence-page.test.ts` and `evidence-page-render.test.ts`, and the run 37 fixture in `engine/__fixtures__/run-37/`) and `engine/statements.ts` (pure mapping of the verify and review reports, the task and the evidence step's derived problems, judged verdicts and dropped frames to `statements` rows, with the fields the page needs in each row's `data`: `shouldRows`, `verifyRows`, `reviewRows`, `factoryRows`; test in `statements.test.ts` on the run 37 fixture), `engine/threads.ts` (pure: which problems and choices are open, the operator's statements, and the prompt section that lists them; `threads.test.ts`), `engine/replacements.ts` (pure: who replaced or withdrew whom, `resolveAbout`, and `statementHistory` for the statements inspector; `replacements.test.ts`), `engine/effective-status.ts` (one effective status per should per round; `effective-status.test.ts` also covers the Approve tick `passedItemNumbersFromStatements` in `merge.ts`) and `engine/evidence-from-rows.ts` (rebuilds the page's input from a run's rows and renders `evidence.md` with statement ids; `evidence-from-rows.test.ts` compares it with the report-based page for the run 37 fixture) and `engine/verify-report.ts` (the verify report schema: status, method, proof, diff hunks, walkthrough, decisions, `driveGuidance`) live in `engine/`, with `engine/diff-hunks.ts` (checks a cited hunk against `git diff -U0 base HEAD`) and `engine/drive-guidance.ts` (the pre-session check for repo guidance), tested beside them; `engine/review.ts` holds the review
    prompt, report schema (problems and agent decisions in the evidence page's shape, plus the markdown review and `summary`; each problem carries `next`, and `storedReviewReportSchema` reads older stored reports with `blocking`) and notes text, and the review step is `RunEngine.review`;
    rounds are the run's `round` column plus `RunEngine.startRound` (`RoundError`, `ROUND_START_ROLES` in
    `engine/constants.ts`), and `evidenceOutputDir(home, runId, round)` gives a round's evidence folder;
    the verify step itself is `RunEngine.verify` in `engine/engine.ts`, with its prompt in
    `engine/prompt.ts` (`buildVerifyPrompt`) and `engine/open-questions.ts` finding the asked
    step (implement, fix or verify) a reply answers; `engine/plan.ts` holds the plan step's prompt, output schema (including the scenario and expected-method request for the verification plan) and context path check (the step is `RunEngine.plan`, tested in `engine/plan.test.ts` and the plan step block of `engine/engine.test.ts`); `backlog/plan.ts` also relabels earlier run sections for that prompt; `engine/human-wait.ts` (`humanWaitMs`, the wait before each decision, tested in `engine/human-wait.test.ts`); send back, live abort and plan versions are `RunEngine.sendBack`, `abortRun` and `planVersions` (tested in the sendBack, live session and decisions blocks at the end of `engine/engine.test.ts`, and in `daemon/src/engine-host.test.ts` and `daemon/src/http/send-back-routes.test.ts`); `engine/target-branch.ts` resolves a task's target branch; `engine/feature-merge.ts` holds the prompt text for a parent's feature merge run (parent task and subtasks); `engine/sync.ts` holds the sync step's output schema and the conflict fix text (the step is `RunEngine.sync`); `engine/fix.ts` (which also builds the fix text for a failing verify test rerun; the run detail's per-step `fixSource` is tested in `daemon/src/http/fix-source.test.ts`) holds the fix step's prompt, summary
    schema and notes text (the step is `RunEngine.fix`, started by `RunEngine.startRound(runId, "fix", {source, statementIds?, own?, comment?})`; the input is stored as statement refs plus a comment, and the fix agent answers each with a verdict row); plan approval is `RunEngine.approvePlan` (with the `base-sync` step and `ProjectWatcher`'s `onPlanApprovedByHand`, tested in the approvePlan block of `engine/engine.test.ts`, `watcher/watcher.test.ts` and `daemon/src/engine-host.test.ts`); the merge step and close-out are `RunEngine.approveRun` and the `merge` step in `engine/engine.ts`, with helpers in `engine/merge.ts`, tested in `engine/merge.test.ts`.
- `packages/daemon` (`@factory/daemon`): `factory` CLI (`src/cli.ts`, bin
  `factory`), factoryd lifecycle (`factoryd.ts`, `instance.ts`, `shutdown.ts`,
  `orphans.ts`), config editing and watching, project sync into the watcher manager
  (`projects-sync.ts`), prune, logger, `factory open` (`open.ts`), `factory reply` (`reply.ts`), `factory resolve-conflicts` (`resolve-conflicts.ts`), `factory approve` (`approve.ts`), `factory resume` (`resume.ts`), the shared factoryd lookup and API call (`factoryd-client.ts`), `factory start
  --detach` (`detach.ts`), `factory restart` (`restart.ts`), the dist watcher that restarts factoryd onto a newer build (`build-watcher.ts`) and the backup copy of the running build it falls back to (`build-backup.ts`). `src/test-fixtures/factoryd.js`
  is a plain-JS stand-in factoryd the detach and restart tests spawn. `src/http/` holds
  the HTTP server: `auth.ts` (token, cookies, Host and Origin checks), `session-secret.ts`
  (the persistent browser session secret in `FACTORY_HOME/session-secret`), `router.ts`
  (`Router` with `:param` and trailing `*rest` segments), `static.ts` (web app
  files with SPA fallback), `api-routes.ts` (JSON
  routes, diff, reply, abort, retry, resume, approve and send-back), `evidence.ts` (evidence listing, containment, streaming),
  `events.ts` (`SseHub` for `/api/events`), `transcripts.ts` (finds a session's
  transcript file under Claude Code's projects folder, read-only, with caches),
  `server.ts` (`startHttpServer`).
  Depends on core via `workspace:*`. Its
  `vitest.config.ts` aliases `@factory/core` to core's source, so daemon tests do
  not need core built first.
- `packages/web` (`@factory/web`): React + Vite app, Bundler module resolution.
  `src/lib/` holds the data logic (API client, route parsing, SSE state reducer,
  run classification, warnings, formatting) with unit tests in `lib.test.ts` and
  test-only fixtures; `lib/evidence.ts` (evidence markdown rendering and link
  rewriting) and `lib/assignee.ts` (the `@factory` assignee check behind the card and header chip) with `assignee.test.ts`, `lib/diff.ts` (unified diff parsing) with `evidence.test.ts` and
  `diff.test.ts`; `lib/useRoute.tsx` (router hook and links) with
  `useRoute.test.tsx`; `src/components/` the views, including the task page
  (`TaskPage.tsx`, `TaskParts.tsx`, `BlockedActions.tsx` (block reason, Abort, Retry and Resume with limit fields), `ApproveActions.tsx` (Approve with confirm, merging state, merge outcome), `PlanReview.tsx` (plan view and Approve plan, Send back or Abort for an awaiting-plan run), `ReviewActions.tsx` (Send back with a comment box and Abort with confirm; `SendBackBox` is shared with `PlanActions`), `ResolveConflictsAction.tsx` (Resolve merge conflicts with an optional guidance box, on the task page and the board card), `NeedsYou.tsx` (the board strip, with the inline reply), `EvidencePanel.tsx`, `ArtifactViewer.tsx`,
  `DiffView.tsx`) with `TaskParts.test.tsx` and `evidenceDiff.test.tsx`;
  `src/styles.css` the one stylesheet; `proxy.ts` the dev proxy config. Tests render
  with `react-dom/server`; a test file that needs a DOM starts with
  `// @vitest-environment jsdom` (`jsdom` is a test-only dependency). Runtime
  dependencies besides React: `marked` (markdown) and `dompurify` (HTML sanitizing).
- `README.md`: what factory is, prerequisites, install and build, a quick start that takes one task
  to merge on a scratch `FACTORY_HOME` and project (every command in it was run; the demo project
  needs a `CLAUDE.md` or other verify guidance and a Haiku implement model such as `claude-haiku-4-5`,
  not the `haiku` alias), where state lives, a command list and development commands. Its
  Documentation section is an index of pages under `docs/`, between the `docs-index` comment markers.
- `docs/`: documentation pages: `workflow.md` (the user guide to one run, operator questions, subtask feature branches, limits and guards; each section ends with a Source line naming the code it describes), `configuration.md` (the hand-written configuration reference; `packages/core/src/config/docs.test.ts` checks that its two examples pass the schemas and that every schema field path appears in it), `cli.md` (the reference for every `factory` command and option; written by hand from `packages/daemon/src/cli.ts` and the per-command modules, not generated, so a change to a command or option needs a matching edit there), `web-app.md` (the guide to the web app: sign-in, board, task page, plan approval, operator questions, evidence page, diff, approve and send back, runs view, Abort and Retry; every image comes from `screenshots.sh`), `screenshots.md` (how to refresh the images) and `troubleshooting.md` (where logs, `factoryd.json`, `state.db` and evidence live, stop, start and restart, and symptom, cause and fix for a stale factoryd, an unwatched project, a main checkout off base, a blocked run and a login failure; each case ends with a "Checked against" line naming source files); `docs/images/` holds the generated PNGs (signed-out, board, task-page,
  plan-review, operator-question, evidence-page, diff, review-actions, runs, blocked-run; never edit by hand).
- `spikes/`: throwaway experiments outside the workspace, each with its own
  package.json.
- `.claude/skills/verify-factory/`: the project's verification skill (TASK-61). `SKILL.md` (Launch,
  Doctor, Drive, Evidence, Cleanup, Helpers), `scripts/` (`launch.sh`, `doctor.sh`, `cleanup.sh`,
  `seed-project.sh` with its `scratch-CLAUDE.md` template, `seed-agent-task.sh` (question, blocked, plain), `drive.py` Python Playwright journeys including plan-to-review and docs-screenshots, `screenshots.sh` (replays the fixture and writes `docs/images/`), `record-fixture.sh` and `record-fixture.py` (record the fixture from real runs, spends about $0.5 to $0.8), `lib.sh`), `fixtures/docs/` (the recorded runs: `rows.json`, evidence files, `project.tar.gz`, `SOURCES.md`), and
  `features/` (README index plus board, task page, runs view, agent question reply, plan approval, abort, retry and resume,
  sign-in persistence). It starts a scratch factoryd with its own FACTORY_HOME, project and port
  under `/tmp/verify-factory` and never touches the user's instance on 4747.
- `.claude/skills/update-docs/`: the docs freshness skill (TASK-98.8). `SKILL.md` maps source areas (CLI, HTTP routes, config schemas, engine steps, web components) to the `docs/` pages and README sections they affect, says how to check and update a page against the code, and when to re-run `screenshots.sh`. Instructions only, no scripts; factory's implement and verify steps and interactive sessions use it.
- `backlog/`: this project's own tasks (Backlog.md).
- `_memory/`: durable project context. `basicTruths/` first, designs and reference
  notes in `knowledgeBase/`, session handoffs in `currentState/`.

Root scripts: `pnpm build`, `pnpm test`, `pnpm typecheck` (each runs `pnpm -r`).

The Statements inspector joins packages/core/src/engine/inspector.ts (current state), the run-scoped route in packages/daemon/src/http/api-routes.ts and packages/web/src/components/StatementInspector.tsx. The synthetic scratch fixture lives in demo/inspector/seed.mjs.
