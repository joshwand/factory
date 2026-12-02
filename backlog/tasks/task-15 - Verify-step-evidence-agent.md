---
id: TASK-15
title: 'Verify step: evidence agent'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-02T05:33:31Z'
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
- [x] #1 The verify step runs an agent session in the worktree that reads the task (description, acceptance criteria, DoD, verification plan), the diff against base and the repo's own guidance; factory starts the configured dev server first and gives the session the MCP servers the project's config allows for the verify step
- [x] #2 The agent reports a result per acceptance criterion and DoD item, plus its regression and working-agreement checks, each citing an artifact it captured; a result without one counts as fail
- [x] #3 The agent packages its write-up, artifacts and results in the evidence format defined by TASK-14, and the verify step's cost is recorded on its step
- [x] #4 The agent may write only to the run's evidence folder; a change to the worktree during the step blocks the run (tested)
- [x] #5 The agent reruns the project's configured test command as a backstop and reports its exit code and the transcript file in its report; factory blocks the run when the exit code is non-zero or the transcript is missing, regardless of other results
- [x] #6 When the repo has no verification guidance, the write-up says so and suggests adding a verification skill
- [x] #7 Project config: verify.tests and verify.app (start, url, instructions) replace the old verify list schema
- [x] #8 Demonstrated on a sample project with one passing and one failing check
- [x] #9 MCP servers are discovered from the project's .mcp.json and the user's ~/.claude.json (read only); factory.yml can allow or deny discovered servers by name per step (implement and verify); with no setting a step gets none besides factory's own; an allowed name that is not found blocks the step with a clear reason
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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
## How to review

- Branch `task-15` (7 commits on top of main 3b609ff). Nothing is merged; only this record and its artifacts are on main.
- Diff: `git diff main...task-15`
- Run it: a scratch factoryd built from this branch is running on port 4848 (`FACTORY_HOME=/tmp/task14-home`, project `/tmp/task33-scratch`). From the worktree `.claude/worktrees/agent-a326092a96df1026a`: `FACTORY_HOME=/tmp/task14-home node packages/daemon/dist/cli.js open`, then scratch tasks TASK-13 (run 17) and TASK-14 (run 18).

## What changed for you

Runs now go implement, verify, evidence, then wait for you. Verify is an agent session (its own model, `models.verify`, falling back to the implement model) that reads the task, the verification plan, the diff and the repo's own guidance, exercises the change, saves artifacts to the run's evidence folder and returns a report with a result per acceptance criterion and Definition of Done (DoD) item, its own regression and working-agreement checks, and the test rerun. The evidence step from TASK-14 turns that into evidence.md, stored results and the notes summary.

Run 18 on the scratch project: the task asked for whisper.sh (criterion 1) and claimed greet.sh "still prints Good morning" (criterion 2, false on purpose). The implementer asked about the contradiction, I replied with `factory reply`, it finished, and verify passed criterion 1 and failed criterion 2 with the reason. It also reran `./tests.sh` and suggested adding a verification skill because the repo has none:

![Task page for run 18](../../_memory/knowledgeBase/evidence/TASK-15/run18-verify.png)

Run 17 (the first build, before the review fixes) shows the same with a different false criterion: [screenshot](../../_memory/knowledgeBase/evidence/TASK-15/run17-verify.png), [evidence.md](../../_memory/knowledgeBase/evidence/TASK-15/run17-evidence.md).

Notes summary written for run 18:

```
Evidence for run 18: 3 pass, 2 fail
Failing: AC 2, check 3
Run page: http://127.0.0.1:4848/p/task33-scratch/t/TASK-14?run=18
```

Guards on the verify agent: its file tools may write only inside the evidence folder and never to the implementer's `verification-plan.md`. Because shell commands cannot be limited, factory snapshots the worktree after the dev server is ready (HEAD, branch, status, git index flags, the shared git exclude file and hooks) on the first verify attempt, keeps that snapshot across restarts, and blocks the run if anything changed, also when the session failed. The test rerun counts only if the reported command equals `verify.tests` exactly, the exit code is 0, and the transcript is a non-empty file in the evidence folder written during verify.

## Significant changes

- Config: the old `verify` list is replaced by `verify: { tests, app: { start, url, instructions } }`; a list-shaped `verify` is rejected with a message. New `models.verify` and `steps.<implement|verify>.mcp: { allow, deny }`. Unknown keys in these blocks are now errors. This repo's factory.yml gains `verify.tests: "pnpm -r test"`.
- MCP servers: new discovery module reads (never writes) the project's `.mcp.json` and `~/.claude.json`. Steps with no setting get only factory's own question server, as before. This applies to implement too.
- The asked/reply/resume logic of implement moved into a shared helper used by implement and verify; replies go to whichever step asked. Behaviour for implement is unchanged (checked by the reviewer against main).
- The dev server module from TASK-28 is now used, by verify.
- Report format: `testRun` field added.
- Docs: design sections 4, 6, 7, 8.3; systemArchitecture.md and repoStructure.md.

## Evidence per criterion

| Item | Result | How it was shown | Artifact |
| --- | --- | --- | --- |
| AC 1: session reads task, plan, diff, guidance; dev server first; allowed MCP servers | shown in tests; partly live | Engine and prompt tests; live runs 17 and 18 show the session and prompt use. The dev server and MCP servers were not exercised live (the scratch project has neither) | engine.test.ts "verify step" group: dev server, MCP servers; prompt.test.ts buildVerifyPrompt; run 18 screenshot |
| AC 2: a result per AC, DoD item and check, each citing an artifact, else fail | shown | Live run 18 (a check with no artifact became fail); TASK-14 tests | [run 18 evidence.md](../../_memory/knowledgeBase/evidence/TASK-15/run18-evidence.md) |
| AC 3: packaged in TASK-14's format; verify cost on its step | shown | Live: verify $0.10 on its step; engine test checks the saved report and cost | run 18 steps table |
| AC 4: writes only to the evidence folder; worktree change blocks (tested) | shown in tests | verify-guard.test.ts (verify mode, git-state escapes); engine "worktree must not change" and "baseline and failed sessions" groups | test names in those groups |
| AC 5: agent reruns tests and reports them; factory blocks on non-zero, missing or invalid transcript | shown | Engine "test rerun" and "test rerun checks beyond the exit code" groups; live run 18 Test rerun section | [run 17 transcript](../../_memory/knowledgeBase/evidence/TASK-15/run17-tests-run.log) |
| AC 6: no guidance means the write-up says so and suggests a skill | shown | Live runs 17 and 18 write-ups; prompt test | run 18 evidence.md, "How I checked" |
| AC 7: verify.tests and verify.app replace the old schema | shown | config.test.ts (new shape, old list rejected, strict keys, url with {port} needs start) | config.test.ts |
| AC 8: sample project with one passing and one failing check | shown | Live runs 17 and 18 | screenshots above |
| AC 9: MCP discovery and per-step allow/deny | shown in tests only | discovery.test.ts; engine "MCP servers" group (allow, deny, "*", missing, invalid). Not run live with a real server | test names |
| DoD 1: memory files reviewed | shown | systemArchitecture.md and repoStructure.md updated on the branch | diff |
| DoD 2: design reconciled | shown | Sections 4, 6, 7, 8.3 updated on the branch | diff |
| DoD 3: narrow tests, then pnpm -r test once | shown | core 426 + 2 skipped, daemon 118, web 152; typecheck clean | [test summary](../../_memory/knowledgeBase/evidence/TASK-15/test-summary.txt) |

## Deviations, judgment calls and open questions

1. The dev server and MCP servers are covered only by tests, not by a live run, because the scratch project has no app and no servers configured. Do you want a live run with chrome-devtools on a small web page before merging, or leave that to the Studio pilot (TASK-24)?
2. When a repo has no CLAUDE.md or AGENTS.md, the verify agent reported a "working agreements" check as fail (no artifact to cite). That adds a fail that means "nothing to check". Should the prompt tell it to say so in the write-up instead of reporting a check?
3. `${VAR}` placeholders in MCP server definitions: the bundled claude binary appears to expand them, but this is not confirmed for servers passed through the SDK, and only variables on factory's environment allowlist would be visible.
4. Factory ignores Claude Code's approval lists for project MCP servers, so `allow: ["*"]` can start a project server you never approved in Claude Code. Noted in design section 7.
5. Name clashes between MCP sources resolve project `.mcp.json` first, which differs from Claude Code's own order. Follows your wording; noted in the design.
6. If factoryd is killed hard during verify, the dev server keeps running (its pid is not stored), and the resumed step starts another one.
7. In run 17 the implementer left untracked log files in the worktree as well as the evidence folder. They are not committed, so they do not merge, but it is an implement prompt issue worth a follow-up task.
8. Four core tests timed out once at 5 seconds under heavy machine load and passed on rerun.

## Independent review

Built by Sonnet subagents; reviewed by an Opus subagent. Nothing blocking. Findings and what was done:

1. Git operations that left `git status` clean (assume-unchanged, skip-worktree, exclude file, branch switch, hooks) escaped the worktree check: snapshot now covers them; tests for each.
2. The baseline was retaken on every attempt, so edits before a restart were absorbed, and failed sessions skipped the check: baseline stored once per run; check runs on failure too.
3. The test rerun could be satisfied by another command or any old file: exact command, non-empty transcript written during verify, factory files refused.
4. Dev server writes would block the run: baseline taken after the server is ready; reason names possible causes.
5. The prompt never named the base commit: full sha now in the prompt.
6. Verify could rewrite the implementer's plan file: denied.
7. Unknown config keys dropped silently (a typo disabled a deny list): strict schemas.
8. Invalid server definitions reported as missing: reported separately.
9. MCP precedence differs from Claude Code: documented (open question 5).
10. Overstated test name: renamed.
11. Missing tests (dev server stop on asked and on worktree block; deny for verify): added.
12. `{port}` in url without start: config error.
Plus a cosmetic fix from the live run: inline code in evidence table cells now renders as code.

## Diff summary

- Config: `config/schema.ts` (verify, models.verify, steps.*.mcp, strict keys), tests; `factory.yml`.
- MCP: `mcp/discovery.ts` (read-only discovery, allow/deny), tests.
- Guard: `guard/hook.ts` (verify mode), `guard/worktree-snapshot.ts` (snapshot and compare), tests.
- Engine: `engine.ts` (verify step, shared asked/reply helper, dev server, MCP per step, report saving, test rerun checks), `prompt.ts` (verify prompt), `verify-report.ts` (testRun), `open-questions.ts` (reply to either step), `evidence.ts` (Test rerun section, cell escaping), `constants.ts`, tests.
- Daemon: tests for verify questions and replies.
- Docs: design sections 4, 6, 7, 8.3; systemArchitecture.md, repoStructure.md.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Runs now go implement, verify, evidence, awaiting-human. Verify is an agent session (models.verify, falling back to implement) that reads the task, plan, diff and repo guidance, exercises the change, reruns verify.tests and returns a report per acceptance criterion, DoD item and check. Factory limits its file tools to the evidence folder, blocks the run on any worktree change against a baseline kept across restarts, and accepts the test rerun only for the exact configured command with a fresh non-empty transcript. MCP servers are discovered read-only from .mcp.json and ~/.claude.json and chosen per step with allow and deny lists. Demonstrated live on the scratch project (runs 17 and 18: one pass, one fail, operator question and reply). Dev server and MCP servers are covered by tests only; a live check is left to the Studio pilot (TASK-24, user decision). Approved and merged as 5c59802; tests on main: core 426 + 2 skipped, daemon 118, web 168. Follow-up: TASK-53 (stray files after implement).
<!-- SECTION:FINAL_SUMMARY:END -->
