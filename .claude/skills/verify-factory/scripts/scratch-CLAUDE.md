# vf-demo

This is a scratch repo for verifying a task runner. It has no server, no web app and no tests. There is no app to start.
Tasks produce plain files (for example `slogan.txt` or `hello.txt`) in the repo root.

## How to verify a task

Check each acceptance criterion in the task worktree with plain commands, and attach the command transcript as evidence:

- `ls` to confirm the expected file exists in the repo root.
- `cat <file>` to confirm its contents match what the task asked for.
- `git diff main...HEAD` to confirm the branch changes only what the task asked for.

There are no tests, so the test command does not apply. There is no working agreement beyond this file.
