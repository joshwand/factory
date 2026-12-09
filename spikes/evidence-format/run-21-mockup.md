# TASK-159.4: Copilot provider profile and GitHub sign-in in the extension

Run 21 · vsagent · branch `factory/TASK-159.4-r1` · 28 commits, 8 of them this run's own · this run's work: 18 files, +997 / -30 (38 files, +5627 / -119 against main, because the branch carries `feature/task-159-copilot-inference`)

> Mockup of the proposed evidence format, filled from run 21's real evidence, diff, plan and
> task. Run 21 never opened VS Code. The screenshots in the walkthrough come from a cloud VS Code
> check that the orchestrator ran after the run, on a VSIX built from this run's last commit
> (`9129cbf`); the task notes record it. Under the proposed rules this run would have been
> blocked at verify, because vsagent has no verification skill. Nothing in the walkthrough is
> invented; steps no one captured say so.

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🔴 cancelling GitHub sign-in shows a raw error | 🟡 resume says "profile is missing" instead of the repair step | 🔴 run never opened VS Code | 🟡 memory edits committed on the task branch | 🟡 3 · 🟢 5 |

## Problems

Proposed fixes have not been made. Adopt them in a send-back, or leave them.

### Wrong or missing

🔴 **Cancelling VS Code's GitHub sign-in prompt shows a raw error** · AC 3: clear repair message instead of a failed turn

- Expected: a message that tells the user to sign in and names "SessionPlane: Sign In to GitHub for Copilot (unofficial)".
- Actual: "SessionPlane: could not create session: Error: User did not consent to login." (Walkthrough, Scenario B).
- Comments: `getSession` rejects when the user cancels, and `pushCredential` (`copilot-inference.ts:193-208`) rethrows any error that is not an RPC error. The test fake for `getSession` never rejects, so no unit test could catch this. This is the first-use path for the default token source.
- Proposed fix: treat a cancelled or failed `getSession` as signed out.

🟡 **Some daemon errors get the wrong repair message** · AC 3: clear repair message instead of a failed turn

- Expected: each cause gets its own message.
- Actual: `copilot-inference.ts:205-207` shows `InvalidParams` as "restart the daemon", but `server.ts:3054-3062` also returns `InvalidParams` for a rejected token or login. `server.ts:3066` turns every gh failure into `AuthRequired`, which the extension shows as "The gh CLI has no GitHub login" even when gh is missing or timed out.
- Proposed fix: the daemon returns the gh failure code as error data, and the extension maps each code to its own message.

🟡 **Creating a session before the daemon connects shows an unhandled command error** · AC 3: clear repair message instead of a failed turn

- Actual: `setCredential` throws a plain `Error` (`extension.ts:588`), `copilotRepairText` returns nothing for it, and create rethrows it (`extension.ts:942`).
- Proposed fix: a typed not-connected error with its own repair message.

🟡 **The memory edits are committed on the task branch** · DoD 1 and 2: architecture and design reconciliation

- Expected: AGENTS.md: "Memory edits go to the main checkout, never to a `_memory/` copy inside any executor's worktree directory."
- Actual: `9129cbf` changes `systemArchitecture.md` and `copilot-claude-transport.md` on `factory/TASK-159.4-r1`. The design's status line says the extension side "is built on its subtask branch and not yet merged into that feature branch", which goes stale on merge.
- Comments: the implementer flagged this in its notes.
- Proposed fix: the orchestrator moves both edits to main and corrects the status line.

### Incomplete

🟡 **Resuming a Copilot session with the setting off or the workspace untrusted says the profile is missing** · AC 5: machine settings and trusted workspaces only

- Expected: the disabled or untrusted repair message that create shows (`MESSAGE_DISABLED`, `MESSAGE_UNTRUSTED`).
- Actual: `extension.ts:766-774` shows "Session uses provider profile 'github-copilot', but that profile is missing. Restore its configuration before resuming." and never reaches `prepareLaunch`.
- Comments: the test "selecting the preset while the feature is off reports a missing profile, not a launch" asserts the missing-profile wording for selection.
- Proposed fix: on resume, recognise the Copilot preset id and show the proper repair message.

### Unobserved or weakly checked

🔴 **The run never opened the extension in VS Code** · Scenarios A to C: setup, cancelled sign-in, gh source

- Expected: the risk notice, sign-in prompt and repair messages seen in a real VS Code.
- Actual: unit tests with fakes only. The later VS Code check at the same commit passed 8 of 9 steps and found the cancelled sign-in bug above.
- Comments: vsagent has a cloud VS Code harness (`scripts/verify-cloud`) but no verification skill, so verify did not use it.
- Proposed fix: add a vsagent verification skill that drives `scripts/verify-cloud`.

🟡 **The live turn used the gh token and bypassed the extension** · AC 4: live turn with tool use

- Expected: a turn on the default VS Code sign-in source.
- Actual: `live-turn.log` drives the daemon directly: `setCredential: {"status":{"state":"available","source":"gh"}}`.
- Proposed fix: one live turn through the extension with `tokenSource` set to `vscode`.

🟡 **Half the plan's edge cases have no result** · verification plan: edge cases

- Expected: results for all 10 listed edge cases.
- Actual: no result for `getSession` throwing, a different login mid-session, daemon restart, a profile persisted without `transport`, or several windows answering `credentialNeeded`. The dismissed sign-in prompt is tested only with a fake that cannot reject.
- Proposed fix: the verifier runs them on the send-back.

🟡 **AC 8 records only what one individual-plan account could reach** · AC 8: live findings recorded

- Actual: no 403 or 429 body, no Opus or Fable thinking style, no business or enterprise plan; Sonnet chose not to think, so thinking was shown on Haiku only.
- Comments: the criterion says "where reachable", so the wording is met; the task left this box unchecked.
- Proposed fix: accept as partly met, or a follow-up with another account.

🟢 **No test shows the daemon client passes the flag to the daemon** · AC 5: machine settings and trusted workspaces only

- Actual: a test covers `copilotDaemonEnv`; `extension.ts:625` passes it to `spawnEnv`, checked by reading. The later VS Code check saw the preset appear after a daemon restart.
- Proposed fix: none needed for merge.

🟢 **The lint check failed because vsagent has no lint script** · verification plan: evidence

- Actual: the plan listed `lint.log`; the root `package.json` has no lint script, so no one ran lint.
- Proposed fix: leave lint out of vsagent plans.

## Decisions the agent made

These are in the change as built. Overrule any you disagree with.

- 🟡 **Turning the setting on needs "SessionPlane: Restart Daemon"** · AC 5: machine settings and trusted workspaces only. The daemon flag is set at spawn; the docs and the repair message say so.
- 🟡 **A silent refresh with no GitHub session clears the daemon's credential for every window** · AC 2: token from VS Code sign-in, memory only, refreshed. A resume in a window whose session expired signs all windows out. Undocumented and untested.
- 🟡 **The run merged `feature/task-159-copilot-inference` into its branch before coding** · verification plan: preparation. The worktree started from main, so this branch must merge into the feature branch, not main.
- 🟢 **Added the command "SessionPlane: Sign In to GitHub for Copilot (unofficial)".** Not asked for; the design records it as a deviation.
- 🟢 **Added a fourth model slot, Background model (`smallFast`)** · AC 7: per-slot default models.
- 🟢 **The preset's model catalog lists only Haiku 4.5** · AC 7: per-slot default models. TASK-159.5 supplies the live list; the picker shows "GitHub Copilot (unofficial) claude-haiku-4-5".
- 🟢 **The token is pushed again when the workspace becomes trusted.** Not asked for.
- 🟢 **The settings screen's baseline digest still lists the Copilot preset when the setting is off.** Not asked for; left as-is because it only feeds the digest.
---

## Walkthrough

Run 21's plan listed tests per criterion and no user scenarios. The scenarios below follow the
checklist of the later VS Code check (cloud sandbox, VS Code 1.105.1, VSIX from `9129cbf`, no
GitHub credential in the sandbox). Screenshots are in
`/Users/josh/Dropbox/documents/_code/vsagent/docs/verify-evidence/TASK-159.4/2026-12-06T08-14-25-952Z-80995/`.

### Scenario A: First-time setup through the risk notice

*Spec:* the preset is hidden until the user turns it on, then carries "(unofficial)" and asks for risk consent once.

| Step | Frame |
| --- | --- |
| 1. Open the provider picker with default settings | `003-picker-default.png`: "Claude Code and Codex CLI entries only, with no GitHub Copilot (unofficial) entry." |
| 2. Search settings for `copilotInference` | `004-settings-copilot.png`: "Copilot Inference: Enabled (unchecked) and Token Source (vscode); the description mentions an undocumented endpoint, Copilot credits and own risk." |
| 3. Turn it on, run Restart Daemon, open the picker | `006-picker-after-enable.png`: toast "daemon restarted on the current build"; picker lists "GitHub Copilot (unofficial) claude-haiku-4-5". |
| 4. Choose it and press Cancel on the risk notice | `010-declined-message-expanded.png`: "GitHub Copilot (unofficial) was not started because the risk notice was not accepted. The session was not started." |
| 5. Choose it a third time, after accepting once | `016-third-choice.png`: no risk notice; the GitHub sign-in prompt comes up directly. |
| 6. Open the profile in SessionPlane settings | `021-copilot-profile-slots.png`: Opus, Sonnet and Haiku default model fields, plus a Background model field. |
| 7. Run in an untrusted workspace | **Not observed.** The sandbox script turns workspace trust off. Needed: the picker without the preset in an untrusted folder. |

### Scenario B: User cancels the GitHub sign-in

*Spec:* a signed-out user gets a sign-in message naming the sign-in command, and no turn starts.

| Step | Frame |
| --- | --- |
| 1. Accept the risk notice | VS Code shows "The extension 'SessionPlane' wants to sign in using GitHub" (step 5 of the check). |
| 2. Press Cancel | `015-hover-error.png`: "SessionPlane: could not create session: Error: User did not consent to login." (see Problems: cancelling VS Code's GitHub sign-in prompt shows a raw error) |
| 3. Run the sign-in command and cancel | `017-signin-command.png`: the "wants to sign in using GitHub" prompt with Cancel and Allow. |

### Scenario C: Token source set to gh, no gh login

| Step | Frame |
| --- | --- |
| 1. Set Token Source to gh and choose the preset | `027-gh-result-expanded-2.png`: "SessionPlane: The gh CLI has no GitHub login. Run "gh auth login" in a terminal, or set sessionplane.copilotInference.tokenSource to "vscode". The session was not started." The check did not record whether gh was installed. |

### Scenario D: A Copilot session completes a turn with tool use

*Spec:* a Claude session on the Copilot profile writes and reads a file.

| Step | Frame |
| --- | --- |
| 1. Sign in through VS Code and start a session | **Not observed.** The run drove the daemon directly with the gh token. Needed: the session view after a reply, with the "(unofficial)" chip. |
| 2. The daemon gets the credential | `live-turn.log`: `setCredential: {"status":{"state":"available","source":"gh"}}` |
| 3. The turn runs Write then Read | `live-turn.log`: `block=tool_use(Write) stop=tool_use :: {"file_path":"/private/tmp/copilot-live/work/hello.txt","content":"hi"}`, then `block=tool_use(Read)`, then "Done. The file `hello.txt` has been created and contains exactly the word `hi`."; `--- work/hello.txt: hi` |

### Scenario E: Setting turned off, user resumes a Copilot session

| Step | Frame |
| --- | --- |
| 1. Turn the setting off and resume | **Not observed.** By reading, the user sees "Session uses provider profile 'github-copilot', but that profile is missing." (see Problems: resuming a Copilot session with the setting off says the profile is missing). |

---

## Coverage

Method: **observed** = watched in the real app (here, only in the later check at the run's commit) ·
**test** = automated test, assertion cited · **read** = code or diff read · **none** = not checked.

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| AC 1: preset labelled unofficial | 🟢 pass | test + observed | `copilot-inference.test.ts:104` `displayName` contains "(unofficial)"; Scenario A step 3 | checked |
| AC 2: token from VS Code sign-in, memory only, refreshed | 🟡 pass, refresh not observed in the real app | test | "pushes the session silently, and does nothing before the notice is accepted"; "sends a clear when the GitHub session was removed"; "never persists the token in global state" | silent clear signs out every window |
| AC 3: clear repair message instead of a failed turn | 🔴 fail | test + observed | Scenario B step 2 raw error; Scenario C step 1 message | wrong messages for InvalidParams, gh failures, daemon not connected |
| AC 4: live turn with tool use | 🟡 pass, gh source, extension not used | observed (daemon only) | `live-turn.log`, Scenario D | checked |
| AC 5: machine settings and trusted workspaces only | 🟡 pass, untrusted not observed | test + observed | "declares both settings machine-scoped with the specified defaults"; "hides the preset by default and shows it only when enabled in a trusted workspace"; Scenario A steps 1 to 3 | resume path says profile missing |
| AC 6: one-time versioned risk notice | 🟢 pass | test + observed | "asks again when the stored notice version is older"; Scenario A steps 4 and 5 | checked |
| AC 7: per-slot default models | 🟢 pass | test + observed | `settings-visibility.test.tsx`; Scenario A step 6 | checked |
| AC 8: live findings recorded | 🟡 pass where reachable | observed (daemon only) | `live-findings.md` Q1 to Q4; 403, 429 and Opus "NOT reachable" | checked |
| AC 9: providers docs | 🟢 pass | read | `docs/providers.md:36-67` at `9129cbf`: "Every request counts against your Copilot credits. Use it at your own risk." | checked |
| DoD 1: architecture reconciliation | 🟡 done, on the task branch | read | `systemArchitecture.md` hunk in `9129cbf` | checked |
| DoD 2: design reconciliation | 🟡 done, on the task branch | read | `copilot-claude-transport.md:3-8` status line | status line goes stale on merge |
| Description: reuse the provider-profile system | 🟢 pass | read | `COPILOT_INFERENCE_PRESET` added to `PROVIDER_PRESETS` in `provider-presets.ts` | |
| Plan edge case: setting off | 🟡 pass, gives "profile missing" | test | "selecting the preset while the feature is off reports a missing profile, not a launch" | see AC 5 |
| Plan edge case: untrusted workspace | 🟢 pass | test | "refuses when the feature is off or the workspace is untrusted, before any prompt" | |
| Plan edge case: user dismisses sign-in prompt | 🔴 fail | observed | Scenario B step 2; test fake cannot reject | missed |
| Plan edge case: `getSession` throws | 🔴 fail | read | `copilot-inference.ts:193-208` rethrows | missed |
| Plan edge case: different login mid-session | 🟡 not reported | none | | not checked |
| Plan edge case: gh missing or not logged in | 🟡 pass for not logged in; gh missing gets the same message | test + read | "with the gh source, never reads a VS Code session and maps a missing gh login to its repair step"; `server.ts:3066` | flagged |
| Plan edge case: daemon restart | 🟡 not reported | none | | not checked |
| Plan edge case: profile persisted without `transport` | 🟡 not reported | none | | not checked |
| Plan edge case: daemon without Copilot support | 🟢 pass | test | "asks for a daemon restart when the daemon has no Copilot support" | |
| Plan edge case: several windows answer `credentialNeeded` | 🟡 not reported | none | | not checked |
| Regression: presets, picker, composer, settings panel | 🟢 pass | test | `webview-tests.log` 1198 passed; `extension-tests.log` 802 passed | |
| Full test rerun `pnpm -r test` | 🟢 pass | test | `verify-full-test-exit.log`: "exit 0"; daemon 1495 passed, 5 skipped | |
| Typecheck | 🟢 pass | test | `verify-typecheck.log`: `tsc -b` with no errors | |
| Lint | 🟢 no lint script | none | root `package.json` scripts have no `lint` | |
| Worktree unchanged after verify | 🟢 pass | read | `factory/git-status.txt` | |

<details>
<summary>Verifier and reviewer narrative, steps and cost, files</summary>

(The current evidence.md's write-up, review sections, step table, factory captures and file
list go here, collapsed.)

| Step | Duration | Cost |
| --- | --- | --- |
| implement | 42.5 s | $3.4262 |
| verify | 441.2 s | $0.3867 |
| review | 70.8 s | $0.7386 |

</details>
