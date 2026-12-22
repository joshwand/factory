# TASK-130: Run budgets should count resumed session costs once

Manual verification · Factory · task-budget-spec · `28a8417..79fe470` · 3 files changed, 49 insertions(+), 6 deletions(-) · approved and merged on main in 0f3fab2

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟢 Totals match | 🟡 Partial | 🔴 Suite failed | 🟡 Independent review pending | 🟡 1 judgment call |

Resuming a session no longer counts earlier spend twice. TASK-122.4 run 1 drops from $49.55 to $18.00. TASK-122.7 run 1 drops from $20.10 to $10.01.

[Open cost comparison](costs.txt) · [Test output](tests.txt) · [Diff summary](diff.txt)

## Problems

### Unobserved or weakly checked

🟡 **Live enforcement across a resume is unproven** · AC 2

- Expected: The displayed total and budget cutoff agree.
- Actual: Historical totals match the step sums. No live run crossed a budget boundary under this change.
- Proposed fix: Exercise a resumed session at a controlled limit.

🔴 **The combined suite has no clean final run** · DoD 3

- Expected: All packages pass together.
- Actual: Three tests failed. All passed in [focused reruns](tests.txt) after two test corrections.
- Comments: Independent review has not taken place.
- Proposed fix: Rerun the complete suite on the final candidate and investigate any recurrence before merging.

## Decisions the agent made

- 🟡 **Keep the highest reported cost when a snapshot decreases. A genuine reset under the same session identifier could undercount spend.** · AC 2

## Walkthrough

### Reconcile the historical charges

Resuming a session no longer counts earlier spend twice. TASK-122.4 run 1 drops from $49.55 to $18.00. TASK-122.7 run 1 drops from $20.10 to $10.01.

| Step | Frame | Caption |
| --- | --- | --- |
| Compare historical runs | [costs.txt](costs.txt) | Compare each snapshot with the amount charged for that step. Session numbers are anonymized. |
| Check the live cutoff | **Not observed** | No historical run was restarted. |

## Coverage

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Count cumulative sessions once including historical runs and independent anonymous steps. | 🟢 Shown | Read-only replay | Store totals equal the independent sum of session peaks for both runs. The Store test also covers anonymous steps. [View](costs.txt) | Unreviewed |
| **AC 2** Budget enforcement and displayed costs agree across resumes, decreases and missing metrics. | 🟡 Partly shown | Store tests | “attributes only new session spend across rounds, missing results and lower snapshots” passed. Live cutoff remains unobserved. [View](tests.txt) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | The Store still owns cost accounting. No architecture or repository layout change was needed. [View](diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | factory-design.md records resumed cost accounting and the preview contract. [View](diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](tests.txt) | Unreviewed |
| Independent review | ⚪ Not verified | Manual | No independent review of this change. | Pending |

<details>
<summary>Verify and review narrative, costs and files</summary>

## Factory facts

task-budget-spec · `28a8417..79fe470` · 3 files changed, 49 insertions(+), 6 deletions(-) · approved and merged on main in 0f3fab2

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task. These are manually assembled records. Factory did not track the cost or duration of this development work.

## Verify write-up

Store computes increments from each session peak on read. Raw snapshots stay intact. No migration. The installed agent library applies its budget to the current call.

The Store still owns cost accounting. No architecture or repository layout change was needed. factory-design.md records resumed cost accounting and the preview contract.

## Test rerun

[Focused and combined test excerpts](tests.txt)

## Review

No independent reviewer. The status judgments above are the implementer's assessment.

## Captured by factory

[Read-only Store comparison](costs.txt) from two existing runs.

</details>
