---
id: TASK-125
title: >-
  Verify report schema should enforce its walkthrough step and qualifier rules
  during the verify session
status: Done
assignee:
  - '@claude'
created_date: '2026-12-17T22:31:06Z'
updated_date: '2026-12-18T01:30:24Z'
labels: []
dependencies: []
type: bug
ordinal: 134000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Run 95 (TASK-98.2) blocked with "the verify session did not return a valid report ... a walkthrough step needs exactly one of `frame` and `notObserved`". TASK-114 and TASK-98.1 hit the same error. The verify agent wrote code-reading steps with only a caption. The rule lives in a Zod refinement in `packages/core/src/engine/verify-report.ts`, and `sdk-runner.ts` passes the SDK `z.toJSONSchema(...)`, which drops refinements. So the SDK accepts the output, the session ends, and Zod rejects the report afterward with no chance for the agent to correct it. The rule should be part of the JSON Schema the SDK enforces, so the SDK rejects a bad step while the session is still running.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The JSON Schema factory passes to the SDK for the verify report rejects a walkthrough step with neither `frame` nor `notObserved`, and one with both
- [x] #2 The Zod verify report schema still rejects those two shapes and accepts a step with exactly one of them
- [x] #3 Code that reads walkthrough steps (evidence, evidence page, web evidence generator) still type-checks and its tests pass
- [x] #4 A test checks the generated JSON Schema itself, so a later change that drops the rule from it fails
- [x] #5 The JSON Schema factory passes to the SDK rejects a criteria or checks entry with status qualified pass and no or blank `qualifier`, and the Zod schema reports the qualifier rule message for it
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Rewrite the walkthrough step schema as a union of two strict objects (frame required, or notObserved required) so the rule appears in the JSON Schema the SDK enforces; keep the rule message for Zod failures.
2. Extract the Zod-to-JSON-Schema conversion from sdk-runner into outputJsonSchema so tests check the exact schema the runner sends.
3. Unit tests: Ajv (the validator whose error format the CLI reports) against the generated schema for frame, notObserved, neither, both, empty notObserved; Zod message test.
4. Live haiku test: agent submits a bad step first; the SDK must reject it in-session and the retry must parse.
5. Update systemArchitecture.md.

6. Added at the user's request: give the qualified-pass qualifier rule the same treatment, as a discriminated union on status for criteria and checks.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Root cause: z.toJSONSchema drops the refinement, and the CLI validates StructuredOutput calls only against the JSON Schema. The run 95 transcript shows the CLI did bounce a missing `caption` in-session, so the mechanism works for rules written as schema structure.
Changes: verify-report.ts step union (strictObject branches with the other field as never/optional; union error message is the old rule message); evidence.ts drops a now-impossible `?? s.caption` fallback; structured-output.ts adds outputJsonSchema used by sdk-runner.ts; ajv 8.20.0 added as a core devDependency for the schema test. The notObserved description now says to use it for steps checked only by reading code or docs.
Mutation check: swapping the old refinement schema back makes the Ajv neither/both tests fail.
Live test (FACTORY_LIVE_TESTS=1, haiku): first call rejected with "/walkthrough/0/steps/0: must have required property 'frame', ... must match a schema in anyOf"; the agent added notObserved and the second report parsed.
Full suite: first two runs each had one timing failure in a different test (concurrency.test.ts, tracked by TASK-95; watcher.integration.test.ts); both pass alone. Third run: web 402 passed, core 1116 passed | 4 skipped, daemon 297 passed.
DoD: systemArchitecture.md updated (SDK runner paragraph and verify report schema). repoStructure.md needs no update (no new files). factory-design.md needs no update: the design already says each step has exactly one of frame and notObserved; this changes only how the schema enforces it.

Review (Sonnet subagent): found no bugs for valid data or stored reports. It found one wording problem: the union's custom message replaced every union failure, so a step missing `caption`, or with `frame: null`, was reported as the frame/notObserved rule. Fixed: the rule message now appears only when every union branch failed on `frame` or `notObserved`; other failures keep Zod's message and nested errors. A new test covers a missing caption.
After the fix: pnpm -r typecheck clean; pnpm -r test: web 402 passed, core 1117 passed | 4 skipped, daemon 297 passed.

Scope added at the user's request: the qualifier rule. criteria and checks entries are now a discriminated union on `status` (withStatus in verify-report.ts): non-qualified statuses with an optional qualifier, or `qualified pass` with a qualifier matching /\S/. needsQualifier and its refinements are removed. Ajv tests cover qualified pass with, without, and with a blank qualifier, plus a plain pass, for both criteria and checks; removing the rule makes 4 tests fail. Live haiku test extended: one StructuredOutput rejection named both /criteria/0 (must have required property 'qualifier') and /walkthrough/0/steps/0; the retry parsed with a qualifier and notObserved. systemArchitecture.md updated for the qualifier union.

Final test runs, after the qualifier change, with machine load averages of 15 to 40 from other programs:
- verify-report.test.ts 56 passed; engine.test.ts 321 passed with --testTimeout=60000 (57 failed at the 5 s default, all TestTimeoutError).
- pnpm -r test --testTimeout=60000: web 402 passed; core 10 failed | 1112 passed | 4 skipped. The failures are in adapter.integration.test.ts, exec.test.ts and concurrency.test.ts (waits timing out, plus follow-on errors).
- The same three files on a clean worktree at HEAD f1e07a9, without this change: the same 5 tests failed (Tests 5 failed | 18 passed), so the failures come from the machine, not this change.
- The last full run that passed is from before the qualifier change: web 402, core 1117 | 4 skipped, daemon 297. DoD 3 stays unchecked because no full run has passed since the qualifier change.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The verify report's walkthrough step rule (exactly one of `frame` and `notObserved`) and its qualifier rule (a qualified pass needs a non-blank `qualifier`) were Zod refinements. z.toJSONSchema drops refinements, so the agent SDK accepted reports that broke them, and factory blocked the run after the session ended (run 95 for TASK-98.2; TASK-114 and TASK-98.1 hit the same error). Both rules are now schema structure: a step is a union of two strict objects, and criteria and checks entries are a discriminated union on `status`. The SDK rejects a bad report during the session and the agent retries.

Also: outputJsonSchema in runner/structured-output.ts is the single place the runner converts schemas; Zod still reports the specific rule messages, and other failures, such as a missing caption, keep their own messages; ajv is a core devDependency for the schema tests.

Verified: Ajv tests against the generated schema, which fail when either rule is removed. A live haiku test showed one StructuredOutput rejection naming both rules, and the retry parsed. Typecheck clean. Full-suite status: see the notes; no full run has passed since the qualifier change, because the machine is overloaded and a clean HEAD fails the same tests.

Follow-up: run 95 (TASK-98.2) is still blocked and can be retried.
<!-- SECTION:FINAL_SUMMARY:END -->
