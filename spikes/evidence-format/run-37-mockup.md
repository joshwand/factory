# TASK-172: Daemon trusts macOS system certificates and logs why Copilot checks fail

Run 37 · vsagent · branch `factory/TASK-172-r1` · 1 commit · 8 files, +223 / -12

> Mockup of the proposed evidence format, filled from run 37's real evidence, diff, plan and
> task. Under the proposed rules this run would have been blocked at verify, because vsagent has
> no verification skill and so the walkthrough could not be produced. The page is shown anyway
> to demonstrate the layout. Walkthrough slots that run 37 never captured say so; nothing in
> them is invented.

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟡 repeat failure after recovery not logged | 🟡 proxy failures log no cause; VS Code error does not name the cause | 🔴 main user flow not observed | 🔴 memory not updated | 🟡 2 · 🟢 5 |

## Problems

Proposed fixes have not been made. Adopt them in a send-back, or leave them.

### Wrong or missing

🔴 **The run did not update memory** · DoD 1 and 2: architecture and design reconciliation

- Expected: `_memory/` updated, or a reason recorded.
- Actual: no change and no reason; `systemArchitecture.md` lines 23 and 39 are out of date.
- Comments: AGENTS.md bars memory edits from the worktree.
- Proposed fix: the orchestrator updates memory on main before the task closes.

🟡 **The daemon does not log a repeat failure after recovery** · AC 5: one log line per probe failure

- Expected: only identical repeats within 30 s are skipped.
- Actual: fail, recover, then the same failure within 30 s logs nothing.
- Comments: `lastProbeLog` is not cleared when a probe succeeds.
- Proposed fix: clear it on success; one line.

### Incomplete

🟡 **Proxy failures still log no cause** · AC 1: daemon trusts system certificates

- Expected: TLS failures on the `/v1/messages` calls log the cause, as the probe does.
- Actual: `copilot-proxy.ts:531`, `:606`, `:650` log only `fetch failed`.
- Comments: AC 6 (capi keeps message and cause) asks for cause logging only on catalog and discovery, so the wording is met.
- Proposed fix: follow-up task.

🟡 **VS Code still shows the same error for every cause** · task description, no AC

- Expected: the description says the user-facing message "cannot tell these apart".
- Actual: "The GitHub Copilot API could not be reached" for every cause; the docs point to `daemon.log`.
- Proposed fix: follow-up task.

### Unobserved or weakly checked

🔴 **No one observed the main user flow** · Scenario A: Copilot session behind TLS inspection

- Expected: daemon env shows `NODE_USE_SYSTEM_CA=1`, and a Copilot session replies.
- Actual: unit tests and code reading only.
- Comments: vsagent has no verification skill.
- Proposed fix: check by hand; add a vsagent verification skill.

🟡 **The verifier skipped the plan's edge cases** · verification plan: regressions

- Expected: results for an error with no cause, a non-Error throw, a string cause, a signed-out probe.
- Actual: no result for any of them.
- Proposed fix: verifier runs them on the send-back.

🟡 **The verifier did not compare test failures with base** · full test rerun

- Expected: the 6 extension failures marked as already failing on base, or new.
- Actual: called unrelated without a base run.
- Proposed fix: factory runs them on base.

🟢 **The no-token test cannot fail** · AC 7: no token in logs or errors

- Expected: a test that catches a leaked token.
- Actual: the fetch stub never sees the token.
- Proposed fix: the stub echoes request headers into its error.

🟢 **The job supervisor passthrough has no test** · AC 3: supervisors inherit the setting

- Actual: `inheritedTlsEnv` in `job-supervisor.ts` was checked by reading only.
- Proposed fix: none; reading is enough for this change.

## Decisions the agent made

These are in the change as built. Overrule any you disagree with.

- 🟡 **Only the supervisors get the setting, not the jobs they run** · AC 3: supervisors inherit the setting. Managed job children keep the scrubbed env.
- 🟡 **The `daemon.log` line puts the full error chain before the cause** · AC 5: one log line per probe failure. It reads `message=CopilotApiError: Copilot request failed: TypeError: fetch failed cause=…` (see Walkthrough, Scenario B).
- 🟢 **An empty-string `NODE_USE_SYSTEM_CA` is kept as-is** · AC 2: host value passes through unchanged.
- 🟢 **Error messages include the original `err.message`, clipped to 300 characters.** Not asked for.
- 🟢 **`clip()` redacts any `Bearer …` text.** Not asked for.
- 🟢 **The background refresh log is one string instead of `log(msg, {error})`.** Not asked for.
- 🟢 **The existing `NODE_OPTIONS` scrubbing moved into `buildDaemonBaseEnv`.** Not asked for; behavior unchanged.
---

## Walkthrough

Scenarios come from the approved verification plan. Run 37's plan listed tests only, so the
scenarios below are the ones the plan should have listed.

### Scenario A: Copilot session on a machine behind TLS inspection, fresh install

*Spec:* sign-in works, and sessions then work without the `launchctl setenv` workaround.

| Step | Frame |
| --- | --- |
| 1. Daemon starts from the extension | **Not observed.** Needed: the daemon's environment (`ps eww <pid>`) showing `NODE_USE_SYSTEM_CA=1`. |
| 2. Start a Copilot session | **Not observed.** Needed: the session view after the first reply. |

### Scenario B: Copilot cannot be reached, user goes looking for the cause

*Spec:* `daemon.log` names the cause, and the docs point there.

| Step | Frame |
| --- | --- |
| 1. VS Code shows the error | **Not observed.** This run did not change the message (see Problems: VS Code still shows the same error for every cause). |
| 2. User opens the troubleshooting docs | Real, from the diff: |
| | "The Copilot API could not be reached · Check your network and try again. Behind TLS inspection (a corporate proxy that re-signs HTTPS), the daemon needs the corporate root certificate; it trusts the operating system certificate store by default (`NODE_USE_SYSTEM_CA`), and a value you set yourself, including `0`, is kept. `daemon.log` records the specific cause, such as `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, `ENOTFOUND` or `TimeoutError`." |
| 3. User opens `daemon.log` | Real line, captured for this mockup by running the merged code against a live HTTPS host from a sandbox that resets outbound TLS: |
| | `copilot availability probe failed: kind=unavailable message=CopilotApiError: Copilot request failed: TypeError: fetch failed cause=ECONNRESET: read ECONNRESET` |

### Scenario C: The same failure repeats

| Step | Frame |
| --- | --- |
| 1. Probe fails 3 times in 30 s | **Not observed live.** The unit test `does not repeat an identical failure inside the failure cache window` asserts one line, then a second line after the window. |
| 2. Fails, recovers, fails again within 30 s | **Not observed.** The code suppresses the second failure (see Problems: the daemon does not log a repeat failure after recovery). |

---

## Coverage

Method: **observed** = watched in the real app · **test** = automated test, assertion cited ·
**read** = code or diff read · **none** = not checked.

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| AC 1: daemon runs with `NODE_USE_SYSTEM_CA=1` | 🟡 pass, not observed in the real app | test + read | `daemon-spawn-env.test.ts`: "turns on system certificates by default" | checked |
| AC 2: host value, including `0`, passes through | 🟢 pass | test | "keeps a host value of %s unchanged" for `0` and `1` | checked |
| AC 3: job and runner supervisors inherit | 🟢 pass | read | `supervisor/client.ts:141` (no env); `job-supervisor.ts` `inheritedTlsEnv` | checked; job supervisor untested |
| AC 4: unit test for the spawn env | 🟢 pass | test | `ext-spawn-env.log`: 4 of 4 | checked |
| AC 5: one probe log line per failure, deduplicated | 🟡 fail | test | `copilot-inference.test.ts:441-442` asserts `kind=unavailable`, `cause=UNABLE_TO_GET_ISSUER_CERT_LOCALLY: …` | bug: repeat failure after recovery not logged |
| AC 6: capi keeps message and cause; catalog and refresh log it | 🟢 pass | test | `copilot-capi.test.ts` cause preserved, catalog and refresh log tests | checked |
| AC 7: no token in logs or errors | 🟡 pass, weak test | test | asserts the secret is absent, but the stub never sees the token | test cannot fail |
| AC 8: tests for cause, timeout, 503, missing `endpoints.api` | 🟢 pass | test | `copilot-inference.test.ts:436-468` | checked |
| AC 9: docs troubleshooting row | 🟢 pass | read | `docs/providers.md` hunk (Walkthrough, Scenario B) | checked |
| DoD 1: architecture reconciliation | 🔴 not met | none | no `_memory/` change | flagged |
| DoD 2: design reconciliation | 🔴 not met | none | no `_memory/` change | flagged |
| Description: user-facing message tells causes apart | 🟡 not done, no AC | none | message unchanged | not checked |
| Plan edge case: error with no cause | 🟡 not reported | none | | not checked |
| Plan edge case: non-Error thrown value | 🟡 not reported | none | | not checked |
| Plan edge case: cause that is a string | 🟡 not reported | none | | not checked |
| Plan edge case: signed-out probe logs nothing alarming | 🟡 not reported | none | | not checked |
| Full test rerun `pnpm -r test` | 🟡 6 failures | test | `full-test.log`; not checked on base | |
| Typecheck | 🟢 pass | test | `typecheck.log` empty | |

<details>
<summary>Verifier and reviewer narrative, steps and cost, files</summary>

(The current evidence.md's write-up, review sections, step table, factory captures and file
list go here, collapsed.)

| Step | Duration | Cost |
| --- | --- | --- |
| implement | 598.7 s | $0.6481 |
| verify | 216.7 s | $0.2674 |
| review | 57.3 s | $0.3892 |

</details>
