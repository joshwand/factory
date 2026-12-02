---
id: TASK-15
title: 'Verify step: evidence agent'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-02T03:55:32Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-14
  - TASK-28
  - TASK-34
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verify step is an agent session that reads the task's requirements and the repo, works out what evidence to produce and how, produces it, and packages it in the evidence format factory presents (TASK-14). It has three jobs: prove the task's requirements were met, prove nothing else broke and the repo's working agreements were followed, and hand that proof to the operator as evidence. Factory does not prescribe how the app is exercised or how related features are tracked; that is the repo's own guidance, such as a verification skill (design section 8.3, user 2026-12-01).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The verify step runs an agent session in the worktree that reads the task (description, acceptance criteria, DoD, verification plan), the diff against base and the repo's own guidance; factory starts the configured dev server first and gives the session the MCP servers the project's config allows for the verify step
- [ ] #2 The agent reports a result per acceptance criterion and DoD item, plus its regression and working-agreement checks, each citing an artifact it captured; a result without one counts as fail
- [ ] #3 The agent packages its write-up, artifacts and results in the evidence format defined by TASK-14, and the verify step's cost is recorded on its step
- [ ] #4 The agent may write only to the run's evidence folder; a change to the worktree during the step blocks the run (tested)
- [ ] #5 The agent reruns the project's configured test command as a backstop and reports its exit code and the transcript file in its report; factory blocks the run when the exit code is non-zero or the transcript is missing, regardless of other results
- [ ] #6 When the repo has no verification guidance, the write-up says so and suggests adding a verification skill
- [ ] #7 Project config: verify.tests and verify.app (start, url, instructions) replace the old verify list schema
- [ ] #8 Demonstrated on a sample project with one passing and one failing check
- [ ] #9 MCP servers are discovered from the project's .mcp.json and the user's ~/.claude.json (read only); factory.yml can allow or deny discovered servers by name per step (implement and verify); with no setting a step gets none besides factory's own; an allowed name that is not found blocks the step with a clear reason
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Approach (draft; items marked DECIDE wait for the user)

Runs go implement -> verify -> evidence -> awaiting-human. The verify step is an agent session in the worktree whose job is the three in design 8.3; it returns `verifyReportSchema` as structured output, which factory saves on its step row (store.saveStepOutput) for the evidence step.

1. Config: replace the old `verify` list with `verify: { tests?: string, app?: { start?, url, mcp: string[], instructions? } }`; add an optional `models.verify` that falls back to `models.implement`, so existing configs keep working. Remove verifyStepSchema; update config tests. Add `verify.tests: "pnpm -r test"` to this repo's factory.yml.
2. Prompt (prompt.ts): task title, description, numbered ACs and DoD from task-items.ts, the run's verification plan (task plan field plus verification-plan.md), the diff against base, the dev server URL when started, the test command, `verify.app.instructions`, the evidence folder, reserved names, ask_operator instruction, and: work out from the repo's own guidance (verification skill, CLAUDE.md, AGENTS.md) how to exercise the app; if there is none, say so in the write-up and suggest adding a verification skill.
3. Write limits: guard hook gets a verify mode where file tools may write only inside the evidence folder. Bash cannot be limited by pattern, so after the session factory compares the worktree to its state before the step (HEAD, `git status --porcelain` of tracked and untracked non-ignored files); any change blocks the run with the paths listed. Gitignored output (node_modules, dist) is ignored. The backlog-untouched check also runs after verify.
4. Test rerun (DECIDE, see question): the configured `verify.tests` command is the backstop; its transcript goes into the evidence folder and a non-zero exit blocks the run.
5. Dev server: when `verify.app.start` is set, factory starts it before the session (devserver module, free port, `{port}` substitution, child env allowlist), puts its log in the evidence folder, and stops it in a finally block and on engine abort. Failure to start blocks the run.
6. MCP servers (DECIDE): names in `verify.app.mcp` resolve to server definitions, merged with factory's question server; runAgentStep gains an extra-servers parameter.
7. Questions: verify may ask the operator like implement. The asked/reply/resume logic in implement() moves into a helper parameterised by role; reply() and replyableQuestions handle the latest asked step of either role. RUN_STATE.verify added and resumable.
8. Evidence when verify blocks (DECIDE).
9. Docs: design sections 4, 6, 7, 8.3; systemArchitecture.md, repoStructure.md.

## Verification plan

AC1 (session reads task, diff, guidance; dev server first; MCP from verify.app): unit test of the verify prompt content (numbered items match task-items, plan, diff, URL, instructions); engine test with the fake runner asserting cwd, model, MCP servers passed, and that a fake dev server was started before and stopped after the session (also on abort and on a failed session).
AC2 (result per AC/DoD plus checks, artifact or fail): engine test that a fake verify report flows to evidence_results; the conversion to fail is already covered by TASK-14 tests. Live: real verify session on the scratch project.
AC3 (packaged in TASK-14 format, cost on its step): engine test that the step output is saved only from a valid structured output; live run shows verify cost in the steps table.
AC4 (writes only to evidence folder; worktree change blocks, tested): guard hook tests for the verify mode (evidence path allowed, worktree path denied, symlink out denied); engine tests where the fake session writes a tracked file, an untracked file, and an ignored file (only the first two block).
AC5 (test rerun backstop blocks, transcript in evidence): engine tests for passing and failing test commands, missing command (skipped with a note), timeout.
AC6 (no guidance -> write-up says so): prompt test that the instruction is present; live run on the scratch project, which has no verification skill, shows the suggestion in the write-up.
AC7 (config schema): config tests for the new shape, the old list shape rejected with a clear message, models.verify fallback.
AC8 (sample project, one passing and one failing check): live run on /tmp/task33-scratch with a task whose second criterion the implementer is told not to do, or a planted defect; evidence shows one pass and one fail with artifacts; screenshots of the task page.
DoD: memory and design reviewed; core, daemon, web suites then pnpm -r test once.

Edge cases: verify asks a question and is resumed by a reply; restart mid-verify resumes the session; structured output fails (blocks, evidence decision applies); budget spent before verify; no verify config at all (session still runs, no dev server, no test rerun); dev server never becomes ready.
Nearby features to re-check: operator replies for implement questions; evidence step output; task page shows verify step and its cost; existing runs in the store.

## Decisions (user, 2026-12-01)

- Test rerun, for now: the agent reruns `verify.tests` and reports it in its report. `verifyReportSchema` gains a `testRun` field (command, exit code, transcript path in the evidence folder). Factory blocks the run when the exit code is non-zero, the field is missing while `verify.tests` is set, or the transcript file does not exist. Factory running the command itself may come later.
- MCP servers: factory discovers server definitions by name from the project's `.mcp.json`, then the user's `~/.claude.json` (top-level `mcpServers` and the entry for the project's main checkout path), reading only. factory.yml picks per step: `steps: { implement: { mcp: { allow: [...], deny: [...] } }, verify: { mcp: { allow: [chrome-devtools] } } }`; `allow: ["*"]` means every discovered server, `deny` removes names from that. With no setting a step gets no servers besides factory's own question server, as today. An allowed name that is not discovered blocks the step with a reason naming it. This replaces the `verify.app.mcp` key. The `steps.<role>` block is also where per-step permissions can go later.
- When verify blocks a run, the evidence step does not run; the run shows the block reason (as for any other blocked step).
- Plan item 4 and item 8 above are settled by these; item 6 is replaced by the MCP decision.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Open from TASK-14 (user, 2026-12-01: decide in this task): when verify blocks a run (for example a failing test rerun), should the evidence step still run so the blocked run has evidence.md and results?
<!-- SECTION:NOTES:END -->
