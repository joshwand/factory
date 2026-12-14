# Ideas for reflection across runs

A reflection step that analyzes past runs is planned and not designed. This file collects
questions it could answer, so they are on hand when the step is designed. Add an idea when a
design discussion produces one, with where it came from and the date. An entry here is not a
commitment to build anything.

Data the analyses can draw on:

- The step metrics factory records today: time, turns, tokens and cost per step, stamped with
  the factory version.
- The `statements` table, once TASK-122 is built
  ([run-statements.md](../designs/run-statements.md)).
- The session transcripts of each step, which hold every tool call an agent made.

## Ideas

| Question | Data | From |
| --- | --- | --- |
| How often does the operator overrule a verify verdict, and on what kinds of requirement? | Statements | Design review of run statements, 2026-12-13 |
| Which operator corrections recur across runs, and could a prompt or a repo rule prevent them? | Statements | Design review of run statements, 2026-12-13 |
| Do agents read the run's statements file without need, or read far more of it than they use? Count the reads per step and the tool calls and tokens they cost. Many wasted reads argue for a targeted lookup or search in place of the file (run-statements.md, open point 4; TASK-122.15) | Session transcripts, step metrics | user, 2026-12-13 |
