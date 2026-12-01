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
