# TASK-122.16: Web app should trace Evidence to stored statements before merge

Manual verification · Factory · task-122-inspector · `f1a5bab..29bd267` · 17 files changed, 231 insertions(+), 11 deletions(-) · approved and merged on main in 99705ed

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟡 Limited fixture | 🟡 Partial | 🔴 Suite failed | 🟡 Independent review pending | 🟡 1 judgment call |

Follow s1 from the original issue to its closure at s2 and reopening at s3. The inspector shows stored fields alongside the current interpretation. This example uses synthetic records.

[Open interactive inspector](inspect.html) · [Test output](tests.txt) · [Diff summary](diff.txt)

## Problems

### Unobserved or weakly checked

🟡 **The three-record example covers only one thread** · AC 2–4, AC 7

- Expected: Trace both directions from Evidence and inspect replacement, split, merge and withdrawal histories.
- Actual: The fixture shows closure and reopening. It does not demonstrate every relationship, reverse navigation or all task-page entry paths. The synthetic run has no Git diff.
- Proposed fix: Capture the missing paths on a populated multi-run task before approving Statements.

🔴 **The combined suite has no clean final run** · DoD 3

- Expected: All packages pass together.
- Actual: Three tests failed. All passed in [focused reruns](tests.txt) after two test corrections.
- Comments: Independent review has not taken place.
- Proposed fix: Rerun the complete suite on the final candidate and investigate any recurrence before merging.

## Decisions the agent made

- 🟡 **Keep failed attempts visible while excluding ineligible records from derived state.** · AC 2–4, AC 7

## Walkthrough

### Compare the same issue across three rounds

Follow s1 from the original issue to its closure at s2 and reopening at s3. The inspector shows stored fields alongside the current interpretation. This example uses synthetic records.

| Step | Frame | Caption |
| --- | --- | --- |
| Open Statements | [inspector.png](inspector.png) | The selected run contains three stored statements. |
| Inspect s1 | [s1.png](s1.png) | The issue reports an unwanted bulk confirmation. |
| Read s2 | [s2.png](s2.png) | The second round confirms the fix and refers to s1. |
| Read s3 | [s3.png](s3.png) | The third round reports the regression against s1. |
| Compare storage | [storage.txt](storage.txt) | Run 1 contains three records. Run 2 contains zero. |
| Check replacement and withdrawal | **Not observed** | This fixture has no replacement or withdrawal. |

## Coverage

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Browse all stored statements for the selected run, including closed records. Show stable IDs, titles, kinds, authors, steps, rounds and creation order. A run with no statements has an explicit empty state. | 🟡 Partly shown | Screen and query | Three records in creation order. Empty run confirmed in storage, no empty-screen capture. [View](storage.txt) | Unreviewed |
| **AC 2** Inspect all stored fields, including body, author and model, time, relationships, severity, routing, verdict status, proof and kind-specific data. Separate raw values from derived state. Navigate replies and references in both directions. | 🟡 Partly shown | Inspection | Stored details and related statements are visible. Other record kinds remain unexercised. [View](inspect.html) | Unreviewed |
| **AC 3** Open a source statement from an Evidence item and locate the item from its statement. Trace effective verdicts to their source IDs using the same rules as Evidence. | 🟡 Partly shown | Thread test | Source identifiers are present. A complete Evidence round trip was not captured. [View](s2.png) | Unreviewed |
| **AC 4** The task page has a visible Statements link that opens the inspector in one click for the run currently shown, including when an earlier run is selected. It works before Evidence is available and requires no detour through the Runs page. Verify the link with a task that has multiple runs. | 🟡 Partly shown | Component test | Run selection is tested. The one-click path before Evidence lacks a recording. [View](tests.txt) | Unreviewed |
| **AC 5** Direct links open the correct run and statement. | 🟢 Shown | Component test | “pins a statement to its run and drops the selection when switching runs” passed. [View](tests.txt) | Unreviewed |
| **AC 6** Trace closure and reopening in a scratch run, compare against storage and test run isolation. | 🟢 Shown | Scratch and tests | Both verdicts refer to s1. The thread test checks closure, reopening and isolation from other attempts and runs. [View](storage.txt) | Unreviewed |
| **AC 7** Connect stored state from delivered integrations including replacements, splits, merges and withdrawals. Defer all historical prompt checks. | 🟡 Partly shown | Inspection | The example follows replies only. Replacement, split, merge and withdrawal need separate examples. [View](s3.png) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | systemArchitecture.md and repoStructure.md describe the inspector. [View](diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | run-statements.md records the inspector rules within the existing factory-design.md model. [View](diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](tests.txt) | Unreviewed |
| Independent review | ⚪ Not verified | Manual | No independent review of this change. | Pending |

<details>
<summary>Verify and review narrative, costs and files</summary>

## Factory facts

task-122-inspector · `f1a5bab..29bd267` · 17 files changed, 231 insertions(+), 11 deletions(-) · approved and merged on main in 99705ed

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task. These are manually assembled records. Factory did not track the cost or duration of this development work.

## Verify write-up

Core derives state from eligible attempts. The daemon returns all stored attempts for the selected run. The task page links to a run-specific inspector. Filters and historical prompts are deferred to TASK-133.

systemArchitecture.md and repoStructure.md describe the inspector. run-statements.md records the inspector rules within the existing factory-design.md model.

## Test rerun

[Focused and combined test excerpts](tests.txt)

## Review

No independent reviewer. The status judgments above are the implementer's assessment.

## Captured by factory

[Stored rows](storage.txt) from synthetic TASK-5 runs 1 and 2. Detail captures use the integrated build. The offline snapshot cannot fetch other runs.

</details>
