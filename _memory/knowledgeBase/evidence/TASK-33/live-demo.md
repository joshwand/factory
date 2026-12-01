# TASK-33 live demonstration

Scratch repo `/tmp/task33-scratch` (Backlog.md, statuses To Do / Up Next / In Progress /
Pending Review / Done), factory home `/tmp/task33-home`, its own factoryd on port 4848
built from a worktree of branch `task-33`. Implement model: claude-haiku-4-5. The
user's own factoryd and `~/.factory` were not touched.

Each demo task asked for a file whose wording "is the operator's decision and is not
written anywhere in this repo; do not invent it."

## Run 2 (TASK-2, fixed build 483a742, includes the review fixes)

Run paused after the first implement step (`sqlite3 state.db`):

```
runs:      2|awaiting-human|
steps:     9|implement|asked|59a1e00e-f3d1-4e3e-91d4-6ef0d8f8327e|5|0.0344712|success
questions: 2|2|9|What farewell message should I write to farewell.txt? Please provide the exact wording you'd like for the launch.|1796108315631||
```

Task while waiting (`backlog task view 2 --plain`):

```
#2 - factory - 2026-12-01 06:58 (UTC)
executor: factory
run: 2
question: What farewell message should I write to farewell.txt? Please provide the exact wording you'd like for the launch.

Status: ◒ In Progress
```

Transcript `59a1e00e-....jsonl` (excerpts):

```
tool_use   mcp__factory__ask_operator {"question":"What farewell message should I write to farewell.txt? ..."}
tool_result Your question was recorded. End your turn now; the operator's reply will be your next message. If a structured summary is required, give it with `left` saying you are waiting on the operator.
StructuredOutput {"changed":"None yet", ..., "left":"Waiting for operator to provide the farewell message text to include in farewell.txt"}
```

Reply through the CLI:

```
$ factory reply 2 "Goodbye from the operator, see you at the next launch."
replied to run 2; the run resumes
exit 0
```

After the resumed step:

```
steps:     9|implement|asked|59a1e00e-f3d1-4e3e-91d4-6ef0d8f8327e|5|0.0344712|success
           10|implement|done|59a1e00e-f3d1-4e3e-91d4-6ef0d8f8327e|6|0.0552426|success
questions: 2|Goodbye from the operator, see you at the next launch.|1796108324284
events:    24|run.stateChanged|implement -> awaiting-human
           25|run.stateChanged|awaiting-human -> implement
           26|run.replied|{"runId":2,"questionIds":[2],"reply":"Goodbye from the operator, see you at the next launch."}
           27|run.stateChanged|implement -> awaiting-human
transcript: user message "The operator replied to your question:\n\nGoodbye from the operator, see you at the next launch." in the same session file
branch:    git show factory/TASK-2-r1:farewell.txt -> Goodbye from the operator, see you at the next launch.
task:      Status: ○ Pending Review
```

A second reply is refused:

```
$ factory reply 2 "again"
run 2 has no open question
exit 1
```

## Run 1 (TASK-1, build deb3ebe, before the review fixes)

Same flow with a greeting file: step 4 `asked` (session ae04edf5-fde8-4964-b834-dae29e2efb99,
$0.057), reply "Hello from the operator, launch day!", step 5 `done` on the same session
($0.073), commit 9c901d6 "Add greeting.txt" with that wording, task Pending Review,
second reply refused with "run 1 has no open question".

## Setup note

The first factoryd start in the scratch home failed to watch the project: the asdf
`backlog` shim exits 126 with "No version is set for command backlog" when factoryd
starts from a directory without `.tool-versions`. Setting `ASDF_NODEJS_VERSION=25.2.1`
fixed it. This is an environment issue, not part of TASK-33.

## Round 2 (after the send-back, build b372e74)

Run 4 (TASK-4, "Add slogan.txt"), Haiku, about $0.07:

- Transcript tool calls in order: `mcp__factory__ask_operator`, `StructuredOutput`, then after the reply `Write`, `Bash`, `Read`, `StructuredOutput`. No ToolSearch: the tool is loaded up front.
- `GET /api/runs/4` while waiting: the question has `open: true`, `reply: null`. After the reply: `open: false`, reply "Less setup, more shipping.".
- Task page while waiting: [q-waiting.png](q-waiting.png), section only [q-waiting-section.png](q-waiting-section.png). Copy put `factory reply 4 -` on the clipboard.
- Reply through standard input, as the page says:
  ```
  $ printf 'Less setup, more shipping.' | factory reply 4 -
  replied to run 4; the run resumes
  ```
- Steps 4 (`asked`) and 5 (`done`) share session 4beeec61-9912-4ef9-9ac3-5df3504e1d05; `slogan.txt` on factory/TASK-4-r1 holds the reply; task Pending Review: [q-answered.png](q-answered.png).

Run 3 (TASK-3, build 74ba6ce, before the round-2 review fixes): the page updated without a reload about 1 s after `factory reply` ([q-live-after-reply.png](q-live-after-reply.png)); the board's Needs you strip listed the waiting run ([board-needs-you.png](board-needs-you.png)); an answered question from run 2 is in [q-answered-older.png](q-answered-older.png).

## Round 3 (reply box on the task page, build cfd7b44 and the one before it)

Run 6 (TASK-6, build 7ef3c14), browser driven by Playwright:

- Waiting: [web-waiting-section.png](web-waiting-section.png). Amber callout, darker text box border (`1px solid rgb(107,119,133)`).
- A 70,000-character reply: Send disabled, "Reply is too long; shorten it and try again." [web-too-long.png](web-too-long.png).
- Ctrl+Enter sent "Build tools people trust.": `POST /api/runs/6/reply` 200 with the cookie and `Origin: http://127.0.0.1:4848`.
- A second copy of the page with its live updates blocked still showed the form; sending from it got the real refusal `409 {"error":{"code":"not-waiting",...}}`, and the box showed "The run is not waiting for a reply." with the text kept and focus in the text box: [web-refused.png](web-refused.png).
- Failure found: after the successful send, "Reply sent." did not show and focus fell to the page body. Cause: factoryd answers the reply only after writing the task comment, so the live update removed the form first and the form dropped its success callback. Fixed in cfd7b44.

Run 7 (TASK-7, build cfd7b44): Ctrl+Enter sent "Be kind, be clear, finish things."; the page fetched the updated run (live update) at ...571 ms, before the POST 200 at ...697 ms, and afterwards the callout was in the info style with "Reply sent." and focus on the "Question from the agent" heading: [web-replied.png](web-replied.png). Steps 34 (`asked`) and 35 (`done`) share session 58e4e756-b568-446f-9e5c-0791ffbd53dd; `values.txt` on factory/TASK-7-r1 holds the reply; task Pending Review. Full answered page from run 6: [web-answered.png](web-answered.png).
