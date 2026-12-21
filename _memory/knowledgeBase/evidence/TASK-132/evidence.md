# TASK-132: Customer demo should show a planning question prevented by Spec Review

Manual verification · Factory · task-budget-spec · `b9a90c4..543e629` · 17 files changed, 140 insertions(+) · approved and merged on main in 0f3fab2

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟡 Run blocked | 🟡 Partial | 🔴 Suite failed | 🟡 Independent review pending | 🟡 1 judgment call |

Replay the planning decision offline, then try both Archive actions in Dispatch. Cancel keeps three requests, Confirm leaves two, and archiving two selected requests immediately leaves one.

[Open offline replay](replay.html) · [Test output](tests.txt) · [Diff summary](diff.txt)

## Problems

### Unobserved or weakly checked

🟡 **The scratch run stopped during Fix** · AC 1

- Expected: Review can inspect the screenshots and finish within budget.
- Actual: Review looked in the checkout for the screenshots. Fix hit the $0.50 limit. The web approval is logged, but the click was not recorded.
- Proposed fix: Repeat Review with the corrected evidence path before claiming a successful run.

🔴 **The combined suite has no clean final run** · DoD 3

- Expected: All packages pass together.
- Actual: Three tests failed. All passed in [focused reruns](tests.txt) after two test corrections.
- Comments: Independent review has not taken place.
- Proposed fix: Rerun the complete suite on the final candidate and investigate any recurrence before merging.

## Decisions the agent made

- 🟡 **Use saved states for a repeatable offline demo. The operator reply was scripted.** · AC 1

## Walkthrough

### Check both paths after approval

Replay the planning decision offline, then try both Archive actions in Dispatch. Cancel keeps three requests, Confirm leaves two, and archiving two selected requests immediately leaves one.

| Step | Frame | Caption |
| --- | --- | --- |
| Review the scope | [specification.png](specification.png) | Open the replay above for the task and the question that preceded this answer. |
| Check approval | [run.txt](run.txt) | The database records approval by web before implementation. |
| Start | [01-initial-state.png](01-initial-state.png) | Three requests are available. |
| Cancel | [02-after-cancel.png](02-after-cancel.png) | All three remain. |
| Confirm | [03-after-confirm.png](03-after-confirm.png) | One archived, two left. |
| Select two in a fresh queue | [04-bulk-selected.png](04-bulk-selected.png) | Two requests are checked. |
| Archive selected | [05-after-bulk.png](05-after-bulk.png) | One remains. The verification log records no second prompt. |

## Coverage

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Rehearse handoff, discovery, approval and evidence without a live wait. | 🟢 Shown | Offline rehearsal | The replay covers handoff, discovery, approved scope and results. The run itself was blocked. [View](replay.html) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | The standalone demo uses existing scratch infrastructure. No architecture or package layout change. [View](diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | The demo illustrates the existing design without changing its contract. [View](diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](tests.txt) | Unreviewed |
| Independent review | ⚪ Not verified | Manual | No independent review of this change. | Pending |

<details>
<summary>Verify and review narrative, costs and files</summary>

## Factory facts

task-budget-spec · `b9a90c4..543e629` · 17 files changed, 140 insertions(+) · approved and merged on main in 0f3fab2

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task. These are manually assembled records. Factory did not track the cost or duration of this development work.

## Verify write-up

The demo adds a seed, saved screens, a local sample app and a navigation test. No production behavior changed in this commit.

The standalone demo uses existing scratch infrastructure. No architecture or package layout change. The demo illustrates the existing design without changing its contract.

## Test rerun

[Focused and combined test excerpts](tests.txt)

## Review

No independent reviewer. The status judgments above are the implementer's assessment.

## Captured by factory

[Dispatch verification log](test-results.txt) covers the sample app only. [Try Dispatch](delivered.html) or read the [rehearsal notes](README.md).

</details>
