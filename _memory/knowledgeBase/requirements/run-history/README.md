# Run history: agreed design

Mockup and decisions for TASK-121 (run history on the task page) and the shared run status pill (TASK-119). Agreed with the operator on 2026-12-10 to 2026-12-12.

## Files

- `mockup.html`: the standalone mockup. It shows six real runs, five replayed to the moment they were waiting, blocked, working, asking a question or refused at merge, plus one merged run, and a table of every status the pill can show. Open it from this folder; it links the web app's stylesheet by relative path.
- `screenshots/v6-*.png`: the mockup in each state.
- `screenshots/in-context-TASK-115-under-run.png`: the history on the real task page, folded to one line under the Run section while the run waits for review.
- `export-run.sh`, `build-mockup.mjs`, `in-context.mjs`: the scripts that made them (see Rebuilding).

## Terms

- Run: one attempt at a task, from pickup to merge or abort, on one branch and worktree with one budget. Retry aborts the run and starts a new run.
- Round: one pass inside a run of build or fix, then check (sync, verify, review, evidence), on the same branch. Round 1 builds; each later round starts with a fix (or a recheck at verify). A new round starts only when the review blocks, the operator sends the run back, a sync hits merge conflicts or the verify test rerun fails.
- Step: one stage run once, with at most one agent session. Steps are numbered across the run. A plan sent back, a resume after a block and approving again after a refused merge add steps but start no round.

## Decisions

1. The history sits directly under the Run section and replaces the Steps, Questions history and Decisions sections.
2. It folds into one line (current round, its cause, a one-line why, totals) unless the run status is working or blocked. When the run needs the operator, the thing to review comes first; when it is working or stuck, the rounds explain why.
3. Rounds are listed newest first; steps inside a round oldest first.
4. Round titles carry their purpose: "Round 1: build", "Round N: fix", "recheck" for a round started at verify.
5. Every cause has a text label saying who started it (Automatic or You) as well as a colour. Send-backs are numbered.
6. There is no free-text "Now:" or "Ended:" line. With newest rounds first, the round above says why a round ended. The run status appears once, as the TASK-119 pill in the Run section.
7. Every label is a fixed template over stored fields. The status has 10 kinds (see the table in `mockup.html`); the run state picks the kind, and awaiting-human is split in order by an unanswered question, a refused merge in the current round, a review that still blocks when no automatic fix round can start, or otherwise ready.
8. The engine records the actor in `run.roundStarted` (TASK-121.2) and records an event when a blocking review reaches the operator, because no automatic fix rounds are left or no blocking problem is for the fix agent (TASK-121.1).
9. The run, round and step glossary goes in the docs, not on the page.
10. Every column of the old Steps table stays; the session id becomes a transcript link with the id on hover.

## Delivery

Each subtask of TASK-121 is one change the operator can see on the task page, with the engine, API and web work it needs (agreed 2026-12-22). They are built in order:

1. TASK-121.1: the pill says when a blocking review reached the operator.
2. TASK-121.2: steps are grouped into rounds, with who started each and a one-line why.
3. TASK-121.3: opening a round shows the full reason.
4. TASK-121.4: blocks, questions, approvals and waits appear between the steps.
5. TASK-121.5: the history folds into one line when the evidence should come first.

Rejected: one subtask each for the engine, the API and the web page. The operator could not judge the first two from what they saw on the page, and no subtask connected the blocking-review event to the pill.

## Rebuilding

The run exports are not committed because they hold review text and operator comments. To rebuild the mockup, export runs from your own `~/.factory/state.db` (read-only) into this folder, then build:

```
./export-run.sh 66 > run-66.json
export PATH="$HOME/.asdf/shims:$PATH"
node build-mockup.mjs 66 71@1796964548318 > mockup.html
```

`in-context.mjs` needs the npm package `playwright` installed outside the workspace. It signs in to the running factoryd on port 4747 with the token from `~/.factory/factoryd.json`, reads task pages only, swaps the mockup in under the Run section and saves screenshots and static copies. The tasks and runs it uses are listed in its `PAGES` constant.
