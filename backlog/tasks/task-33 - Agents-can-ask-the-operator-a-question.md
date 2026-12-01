---
id: TASK-33
title: Agents can ask the operator a question
status: Pending Review
assignee:
  - '@claude'
created_date: '2026-11-29T02:31:53Z'
updated_date: '2026-12-01T07:00:38Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-26
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
An unattended agent that hits a material decision, an unexpected scope change or a missing precondition currently has two bad options: guess, or narrow the task to what it can finish. The user wants any agent step to be able to stop and ask instead (design section 6, operator questions). Kept deliberately small: no new workflow state or view; the run waits like any run awaiting the human.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn
- [ ] #2 After that turn the step ends, the run waits in awaiting-human, and the question is stored on the run and added as a task comment
- [ ] #3 A reply resumes the same session with the reply as the next prompt (CLI command for now; the web app uses the same path later)
- [ ] #4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task
- [ ] #5 Demonstrated once live: a session asks, the reply resumes it, and the run continues
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Approach

1. Core, runner side (packages/core/src/question/ or engine/): an in-process MCP server built per agent step with createSdkMcpServer, server name `factory`, one tool `ask_operator({question})`. The handler records the question in a per-step collector and answers: "Question recorded for the operator. End your turn now without further work; their reply will be your next message. If a structured summary is required, give it with `left` saying you are waiting on the operator." The engine passes it through SessionRunInput.mcpServers, so every agent step gets it through one helper (only implement exists today; later steps call the same helper).
2. Store: migration 3 adds a `questions` table (id, run_id, step_id, question, asked_at, reply, replied_at). Store methods: addQuestion, answerQuestion, listQuestions(runId), openQuestion(runId). Run API (`/api/runs/:id`) includes the run's questions so the web app can show them later.
3. Engine: after an agent session, if the collector holds a question (whatever the structured output or result says, unless a limit or abort ended it), the step ends in a new step state `asked`, the question is stored, the task gets a comment (`executor: factory / run: N / question: ...`, author factory), the task stays in its active status and the run goes to `awaiting-human`. No notes summary for an asked step.
4. Reply: `POST /api/runs/:id/reply {text}` on factoryd (the same path the web app will use). It refuses unless the run is awaiting-human with an open question; stores the reply, comments it on the task, sets the run state back to `implement` (resumable, so a restart also picks it up) and kicks the engine. CLI: `factory reply <run-id> <text>` reads port and token from factoryd.json and posts with the bearer token and a matching Origin.
5. Engine resume: when the last implement step is `asked` and its question has a reply, a new implement step resumes that session id with the reply as the prompt (prefixed "The operator replied to your question:"), with the same output schema, hooks, MCP server and remaining budget. The interrupted-attempt cap counts only interrupted steps since the last asked step. An interrupted step after a reply resumes with the interrupted note plus the reply again.
6. Prompts: implement prompt gains one instruction: when you hit a material decision, an unexpected scope change or a missing precondition, call ask_operator and end your turn rather than guess, narrow the task or substitute an easier one. The constant lives next to the other prompt instructions so later step prompts reuse it.

## Verification plan

- AC1 (tool on every agent step): unit test that the engine passes a `factory` MCP server with `ask_operator` to the runner for implement; unit test of the tool handler recording the question and returning the end-turn text. Artifact: test names and output.
- AC2 (step ends, run waits, question stored and commented): engine test with a fake runner that calls the tool handler: step state `asked`, run `awaiting-human`, questions row, task comment text, task status unchanged (not review), no notes appended. Artifact: test output.
- AC3 (reply resumes the same session): HTTP route tests (200 path, 409 when no open question or wrong state, 400 empty text, auth); engine test that a replied run resumes with resumeSessionId = asked step's session and prompt containing the reply; CLI test or live run of `factory reply`. Artifact: test output plus live CLI output.
- AC4 (prompt guidance): prompt test asserting the instruction is present. Artifact: test output and the prompt text quoted in notes.
- AC5 (live demo): scratch project registered in factoryd with a task written so the agent must ask (for example a task naming a missing precondition). Show: transcript excerpt of the tool call, state.db rows (step asked, run awaiting-human, question), the task comment, `factory reply` output, the resumed step using the same session id, and the run reaching awaiting-human with task in review. Artifacts saved in _memory/knowledgeBase/evidence/TASK-33/.
- DoD1/DoD2: diff of systemArchitecture.md, repoStructure.md and the design doc (operator questions bullet, step state `asked`, reply route).
- DoD3: narrow tests per package during work, then `pnpm -r test` once; summary line in notes.

## Edge cases

- Structured output set on the step: the SDK may push the agent to emit the summary after asking; the question still wins. Check in the live demo.
- Agent asks and keeps working anyway: question still wins, run waits.
- Several ask_operator calls in one turn: all stored, all in one comment.
- A limit, error or abort in the same session: the existing blocked/interrupted path wins; the question is kept on the run for the record.
- Reply to a run not waiting, unknown run, empty text, a second reply: refused with a clear error.
- factoryd restart between reply and pickup: run state is resumable, so it continues.
- Budget already spent at reply time: run blocks with the budget reason.

## Nearby features to re-check

Interrupted-implement resume and its attempt cap, the guard hook and backlog check after a resumed session, the board's Needs you strip (awaiting-human run shows), run API shape for the web app tests.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

- Branch `task-33`, 4 commits on top of main e9d6276, nothing merged into main: 6497c9d (core), deb3ebe (daemon), 483a742 (fixes from the independent review), 4d18f76 (docs).
- Diff: `git diff main...task-33`. A worktree of the branch is at /tmp/factory-task33 (built).
- To try it: run a factoryd built from the branch, give it a task whose wording only you can decide, wait for the run to reach awaiting-human, then `factory reply <run-id> "<your answer>"`. The full demo record is in [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-33/live-demo.md).

## What changed for you

- An agent that hits a decision the task does not settle now asks instead of guessing. It calls an `ask_operator` tool; the run stops in awaiting-human (it shows in the board's Needs you strip), the task stays In Progress and gets a comment `question: ...`.
- You answer with `factory reply <run-id> <text>` (or `-` to read the text from stdin). factoryd stores the reply, comments it on the task, and resumes the same Claude session with "The operator replied to your question:" followed by your text. The run then carries on as usual to Pending Review.
- Replying to a run that is not waiting, or a second time, is refused with a readable message (`run 2 has no open question`).
- The question and reply are on `GET /api/runs/:id` as `questions`; the task page does not show them yet.

## Changes nobody asked for

- New database migration 3 (`questions` table).
- The HTTP router accepts POST routes; `POST /api/runs/:id/reply` is the first write route on factoryd.
- The engine's `kick()` no longer drops a wake-up that arrives while a drain is finishing (pending flag); this also affects the watcher's kicks.
- `RunEngine.stop()` makes replies refuse with `stopping` (HTTP 503) during shutdown.
- The test fake runner records session ids the way the real runner does.
- Web: an optional `questions` field on the run response type, no UI change.

## Evidence per criterion

| Item | Result | How it was shown | Artifact |
|---|---|---|---|
| AC1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn | shown | Engine passes the `factory` server to the runner; tool handler test; live transcript shows the tool call and its "End your turn now" result | engine.test.ts operator-question tests; live-demo.md transcript excerpt |
| AC2 After that turn the step ends, the run waits in awaiting-human, the question is stored on the run and added as a task comment | shown | Engine tests (asked step, rows, comment, status unchanged, no notes); live: step `asked`, run awaiting-human, questions row, task comment, status In Progress | live-demo.md "Run paused" and "Task while waiting" |
| AC3 A reply resumes the same session with the reply as the next prompt (CLI command) | shown | `factory reply 2 ...` exit 0; step 10 has the same session id as step 9; the reply is a user message in the same transcript file; route and CLI tests | live-demo.md "After the resumed step"; reply-routes.test.ts, reply.test.ts |
| AC4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task | shown | `ASK_OPERATOR_INSTRUCTION` in the implement prompt, prompt test | prompt.ts, engine.test.ts |
| AC5 Demonstrated once live | shown | Two live runs on a scratch repo with Haiku (before and after the review fixes): ask, reply, resume, Pending Review with the operator's wording committed | live-demo.md |
| DoD1 systemArchitecture.md and repoStructure.md reviewed | shown | Store, runner, engine, HTTP API, CLI bullets and a live-behaviour note updated; repoStructure lists operator-question.ts and reply.ts | commit 4d18f76 |
| DoD2 Design doc reconciled | shown | Section 6 "Operator questions" now says: step state `asked`, task stays active, one reply for several questions, POST route through `factory reply` until TASK-20 | commit 4d18f76 |
| DoD3 Narrow tests pass, full `pnpm -r test` passes | shown | Full run on task-33 at 483a742: web `Tests 117 passed (117)`; core `Tests 190 passed / 2 skipped (192)`; daemon `Tests 103 passed (103)` | terminal output |

## Deviations, judgment calls and open questions

1. The reply goes through an HTTP route on factoryd (the CLI posts to it) rather than the CLI writing the database, so the web app can use the same route later.
2. The question text is not shown on the task page yet (task says no new view; design says it is shown on the run's page). It is in the API response. Add it here or leave it for TASK-29 / TASK-20?
3. One reply answers every question the agent asked in that turn.
4. If the agent asks and the SDK then gives up on the structured summary, the step still counts as asked. A real limit (turns, budget, time) after asking blocks the run, and the blocked comment lists the unanswered questions; those cannot be replied to.
5. The agent loads the tool through ToolSearch first, which costs one turn per ask. Could be avoided by listing the tool up front; not done.
6. Only the implement step exists today, so "every agent step" is met by one shared helper (`runAgentStep`) that future verify, review and fix steps call. The Codex reviewer (TASK-35) will need its own way to offer the tool.
7. Setup gotcha found in the demo, not part of this task: a factoryd started from a folder without `.tool-versions` cannot run `backlog` through the asdf shim ("No version is set for command backlog") unless `ASDF_NODEJS_VERSION` is set. File a task?

## Independent review

Claude Opus read the full diff (core and daemon) and found no blocking bugs. Its findings, all fixed in 483a742 with tests:
1. Stopping factoryd right after an agent asked lost the question; a restart could resume with only the interrupted note and hand the task to review with nothing done. Now questions are stored before the abort check and the next pickup turns that step into an asked one.
2. A missing structured summary after asking blocked the run, so the operator could not reply. Now it counts as asked.
3. A question in a run that then blocked never reached the task. The blocked comment now lists it.
4. A reply was accepted for any open question in the run, which could reopen a run that had finished. Now only the latest asked implement step's questions can be answered.
5. A kick during the end of a drain could be dropped. Pending flag added.
6. A reply during shutdown could start a session that was aborted at once. Replies now refuse with `stopping`.

## Diff summary

- Core engine (`engine.ts`, `constants.ts`, `operator-question.ts`, `prompt.ts`, `index.ts`, `engine.test.ts`): the tool and its collector, `runAgentStep`, asked and resume handling, `reply()`, the prompt instruction, the kick pending flag, tests.
- Core store (`migrations.ts`, `store.ts`, `store.test.ts`): `questions` table and its methods.
- Daemon HTTP (`router.ts`, `api-routes.ts`, `auth.ts`, `server.ts`, `reply-routes.test.ts`): POST support, the reply route, `questions` on the run response, 413 and 503 statuses.
- Daemon process and CLI (`factoryd.ts`, `cli.ts`, `reply.ts`, `reply.test.ts`, `engine-host.test.ts`): engine reply wired into the server, `factory reply`, shutdown test.
- Web (`types.ts`): optional `questions` type.
- Docs (`systemArchitecture.md`, `repoStructure.md`, `factory-design.md`).
<!-- SECTION:NOTES:END -->
