---
id: TASK-65
title: Record and flag the credential each step session uses
status: Done
assignee:
  - '@claude'
created_date: '2026-12-04T02:06:41Z'
updated_date: '2026-12-04T02:40:21Z'
labels: []
dependencies: []
ordinal: 56000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On 2026-12-03 the user found Claude usage billed to an API key instead of the Claude Max subscription. The cause was outside factory: VS Code had ANTHROPIC_API_KEY in its environment, so every Claude Code session it started (and the factoryd one of them launched) carried the key. Factory drops ANTHROPIC_API_KEY from step children (packages/core/src/runner/env.ts), and a probe confirmed the step CLI then reports apiKeySource "none" (subscription login), while an unfiltered env reports "ANTHROPIC_API_KEY". Factory had no record of which credential a step used, so a future leak (a new env var, an apiKeyHelper in user settings, a CLI change) would go unnoticed until the bill arrived. The SDK system init message carries apiKeySource; "none" is the subscription login.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each step row stores the apiKeySource value from the session system init message (null when the session never sent one)
- [x] #2 A step whose credential source is not a subscription source ("none" or "oauth") is logged by factoryd at warn level with run id, step id, role and the source
- [x] #3 The HTTP API run detail includes each step credential source
- [x] #4 The web app shows a visible warning on a step whose credential source is not a subscription source, and nothing for "none" or "oauth"
- [x] #5 Tests cover: source recorded from init, null when no init, warning for an API key source, no warning for "none"; existing tests still pass
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Verification plan (working agreements section 1)

AC1 (store apiKeySource per step): new migration adds steps.auth_source; runner records it from the system init message. Shown by a sdk-runner unit test with a fake query emitting init apiKeySource "ANTHROPIC_API_KEY", plus a test with no init message leaving it null. Live: a scratch factoryd run (verify-factory skill) and a sqlite query of the steps row.
AC2 (warn log): runner or engine logs warn when source is not "none". Shown by a unit test on the logger call and the scratch factoryd log line from a run launched with ANTHROPIC_API_KEY deliberately allowed through extraEnvAllow is not possible (ENV_DENY wins), so the live check uses a fake/stub runner or a test-only query; the unit test is the main artifact.
AC3 (API): run detail JSON includes authSource per step. Shown by a daemon API route test and a curl of /api against the scratch factoryd.
AC4 (web): task page step list shows a warning badge for a non-"none" source, nothing for "none". Shown by TaskParts render tests and a Playwright screenshot of the scratch factoryd with a step row whose auth_source was set to "ANTHROPIC_API_KEY" in the scratch database.
AC5 (tests): full pnpm test and typecheck output saved to evidence.

Edge cases: resumed sessions (fix rounds) send a new init and must record again; old step rows from before the migration have null and show nothing; unknown future source strings are flagged.
Nearby features to re-check: step metrics (turns, cost) still recorded; runs view and task page render unchanged for normal steps.

Build: subagent in its own worktree on branch task-65; independent review by a different model; evidence in _memory/knowledgeBase/evidence/TASK-65/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

- Branch `task-65` (worktree `/tmp/task-65-wt`), 8 commits, nothing merged to main yet.
- Diff: `git diff main...task-65`
- Run it: `git merge --no-ff task-65` on main, rebuild (`pnpm -r build`), then `factory restart` and `factory open`. Each step's credential source appears in the steps table only when it is not the subscription login.

## What changed for you

Factory now records which credential each Claude step session used (the `apiKeySource` field the CLI reports when a session starts). The subscription login reports `none`. Any other value gets:

- a warn line in the factoryd log as soon as the session starts, with run id, step id, role and the source, once per step;
- an amber note under the step's role on the task page: "Not the subscription login (credential source: ANTHROPIC_API_KEY)".

Steps on the subscription, and steps from before this change, show nothing.

![Step with an API key source](../../_memory/knowledgeBase/evidence/TASK-65/task-page-warning.png)

Normal steps, no warning: [task-page-normal.png](../../_memory/knowledgeBase/evidence/TASK-65/task-page-normal.png)

## Significant changes

- Schema: new migration adds `steps.auth_source TEXT`. Older rows get null.
- API: run detail steps carry `authSource`. No route change was needed, because the route already returns the whole step row.
- Engine: new `RunEngine.credentialWatcher(step)`, passed as `onMessage` to the runner for agent steps and the review step. A failure inside the logger cannot change a step's outcome.
- Constant `SUBSCRIPTION_AUTH_SOURCE = "none"` lives in core's engine.ts, with a copy in web's TaskParts.tsx because web does not import core.
- Docs: systemArchitecture.md and the runner section of factory-design.md.

## Evidence per criterion

| # | Criterion | Result | How shown | Artifact |
|---|---|---|---|---|
| 1 | Step row stores apiKeySource from init, null without init | shown | Runner unit tests: source recorded, "none" recorded, null without init, resumed session on its own row. Live: scratch factoryd database and API | sdk-runner.test.ts; [api-run-detail.json](../../_memory/knowledgeBase/evidence/TASK-65/api-run-detail.json) |
| 2 | Warn log for non-"none" source, with run id, step id, role, source | shown in unit tests only | Engine tests: fields present; fires before the step ends; once when init repeats; once when the step throws; once when the engine stops mid-step; logger throw leaves the step done; none for "none" or null | engine.test.ts. Not seen in a live factoryd log (see question 1) |
| 3 | API run detail includes credential source | shown | Daemon test and a live call against a scratch factoryd returning "none", null and "ANTHROPIC_API_KEY" | server.test.ts; [api-run-detail.json](../../_memory/knowledgeBase/evidence/TASK-65/api-run-detail.json) |
| 4 | Web warning for non-"none", nothing for "none" | shown | Render tests (API key, unknown string, "none", null, field absent) and a headless Playwright screenshot of a scratch factoryd with one step's source set to ANTHROPIC_API_KEY in its database | TaskParts.test.tsx; [task-page-warning.png](../../_memory/knowledgeBase/evidence/TASK-65/task-page-warning.png) |
| 5 | Tests cover the cases; existing tests pass | shown | `pnpm -r test`: web 189 passed, core 520 passed and 3 skipped (the live test), daemon 166 passed. `pnpm -r typecheck` passed | [full-test.log](../../_memory/knowledgeBase/evidence/TASK-65/full-test.log); [typecheck.log](../../_memory/knowledgeBase/evidence/TASK-65/typecheck.log) |

## Deviations, judgment calls and open questions

1. No real session has run through the new code on the API key. Factory's env filter strips the key, so a live API-key step can't happen without changing the filter. The screenshot uses a database value set by hand. Before this task, a direct probe confirmed the CLI reports `none` with factory's filter and `ANTHROPIC_API_KEY` without it.
2. Every value other than "none" is flagged, including `oauth` (likely a `CLAUDE_CODE_OAUTH_TOKEN` subscription token). That's why the text says "not the subscription login" and doesn't say "billed to API key". If you use `CLAUDE_CODE_OAUTH_TOKEN`, say so and `oauth` can be allowed too.
3. The note is a flag only: the step keeps running. Stopping a step on a non-subscription source would be a separate decision.
4. Found along the way, not fixed: the verify-factory skill's `launch.sh` and `seed-project.sh` write the same model for review and implement, which config validation now rejects. The implementer patched them temporarily for the live check and reverted.

## Independent review

Reviewer: Opus subagent reading the diff, after a Sonnet subagent implemented it.

- Should-fix: the warn fired only when a step ended, so a long or crashed step logged nothing. Fixed: it now fires when the init message arrives.
- Should-fix: the warn could fire twice, and a logger error could replace the step's real error. Fixed with a once-per-step flag and a try/catch, both tested.
- Should-fix: no tests for the throw and abort paths. Added.
- Nit: "Billed to API key" was wrong for sources like oauth. Reworded.
- Nit: `role=alert` would be noisy with several flagged steps. Changed to `role=status`.
- Nit: duplicated "none" constant. Kept, since web doesn't import core.
- Nit: no migration upgrade test. Not added; the generic migration test covers how migrations apply.

## Diff summary

- core store (`migrations.ts`, `store.ts`): new column and `Step.authSource`.
- core runner (`sdk-runner.ts`, test): records apiKeySource from the init message.
- core engine (`engine.ts`, test): credentialWatcher warn.
- daemon (`server.test.ts`): API field test.
- web (`TaskParts.tsx`, `types.ts`, `styles.css`, test): step warning.
- memory docs: architecture and design notes.

## Response to review

1. Question 1 (allow oauth), answered a: "oauth" now counts as the subscription along with "none" (`SUBSCRIPTION_AUTH_SOURCES` in core engine.ts and web TaskParts.tsx), with engine and web tests for it. Commit 249015c. Acceptance criteria 2 and 4 reworded to match.
2. Question 2 (keep running), answered a: no change, flag only.
3. Question 3 (verify-factory skill task), answered b: no task created.
4. Merge approved: merged to main as ef7cab4 (`git merge --no-ff`). After the merge, `pnpm -r build` passed and `pnpm -r test` on main passed: web 224, core 586 passed and 3 skipped, daemon 199.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Factory records each step session apiKeySource (from the SDK init message) in steps.auth_source, exposes it as authSource in the run detail API, logs a factoryd warn at session start once per step when the source is not a subscription source ("none" or "oauth"), and shows an amber note on that step in the web app. Prompted by API-key billing on 2026-12-03 that came from VS Code environment, not factory. Verified by unit tests for runner, engine, API and web, a scratch factoryd API call and screenshot; the warn log line was not seen live because factory strips ANTHROPIC_API_KEY from steps.
<!-- SECTION:FINAL_SUMMARY:END -->
