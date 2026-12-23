# Answering an agent question

When an agent step asks the operator something, the run goes to `awaiting-human`. The user answers in the web app's reply form or with `factory reply`, and the run resumes the same session.

## Sub-features

- `question-web-reply` type in the `Your reply` textbox on the task page, choose `Send` (or press Ctrl+Enter or Cmd+Enter); `Reply sent.` appears and the form disappears.
- `question-cli-reply` `factory reply <run-id> <text>` (a lone `-` reads stdin) does the same from a terminal.
- `question-needs-you` the board's `Needs you` strip and the run's card show the waiting run until it is answered. The strip row shows a collapsed `Show question` details section (the question text is hidden until you open it) and the reply box and `Send` stay visible below it.
- `question-resume` after the reply the run leaves awaiting-human and the question moves to the `Questions` history.

## How to get to it (user POV)

- Choose the task in the Needs you strip on the board, then use the reply form on its task page.
- From a terminal: `factory reply <run-id> <answer>`; the task page also prints this command with a Copy button.

## Driving it with Playwright

Preconditions: a fresh Launch (the scratch project needs the default `factory.yml`, with no failing setup) and Claude Code credentials for the user running the skill. Create the run: `$S/seed-agent-task.sh question`. It creates `Pick the project slogan` in Up Next for `@factory`, with text saying the slogan wording is the operator's decision. Model `claude-haiku-4-5`, `perRunUsd` 0.5, `perStepTurns` 12. Every run first waits at `awaiting-plan`: approve it first (`factory approve <run-id>` or the plan-approval controls, see `plan-approval.md`). Expected: after approval the run asks after about 30 s and $0.09; the whole run (implement, review, verify) costs about $0.2 to $0.5. Cleanup stops it.

- **Web reply.** `$S/drive.py journey agent-question`. It waits for a run in `awaiting-human`, opens the board and requires the region `Needs you` to contain the task id, opens `/p/vf-demo/t/<id>`, fills `Your reply` with `Ship it fast.`, clicks `Send`, waits for the status `Reply sent`, then polls `GET /api/runs/<id>` until the state is no longer `awaiting-human`. Screenshots before typing, after typing and after sending.
- **CLI reply.** On a fresh Launch and a fresh question run, `$S/drive.py journey agent-question-cli`. It runs `factory reply <run-id> "Ship it fast."` with the scratch home (expects exit 0 and a line naming the run), then shows the task page in the browser.
- **Side effects.** `sqlite3 -readonly "$FACTORY_HOME/state.db" "select * from questions"` shows the question with its answer after the reply; `select id, state from runs` matches the API; the daemon log `$FACTORY_HOME/logs/factoryd.log` has a `run state changed ... "to":"implement"` line after the reply.

## Gotchas

- This feature spends agent money and needs working Claude Code auth. Without it the run fails instead of asking; report that as the missing precondition.
- The model might not ask. The task text is worded so that it does; if the run finishes without a question, report it and retry once before assuming a defect.
- After the reply the agent may ask a follow-up, putting the run back in awaiting-human. The journey only requires leaving awaiting-human once.
- Run the CLI variant on its own Launch: the web variant already answered the only question.
- `factory reply` with an unknown run id or a run that is not waiting fails with a one-line message and a non-zero exit; try both as negative checks.
- The reply form's Send button is disabled until the textbox has text.
