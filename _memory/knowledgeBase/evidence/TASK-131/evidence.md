# TASK-131: Spec Review should surface code-discovered questions before implementation

Manual verification · Factory · task-budget-spec · `79fe470..b9a90c4` · 15 files changed, 163 insertions(+), 74 deletions(-) · approved and merged on main in 0f3fab2

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟢 Scope preserved | 🟡 Partial | 🔴 Suite failed | 🟡 Independent review pending | 🟡 1 judgment call |

The request mentions one Archive button. Plan found that Archive selected shares its code, asked once, and recorded the row-only answer before approval. Implement asked zero questions.

[Open captioned sequence](sequence.gif) · [Test output](tests.txt) · [Diff summary](diff.txt)

## Problems

### Unobserved or weakly checked

🟡 **The rehearsal did not test overriding a recommendation** · AC 3

- Expected: The operator chooses against an explicit recommendation.
- Actual: The model described a tradeoff without recommending A or B. The scripted reply chose A. The clear task used the earlier prompt.
- Proposed fix: Repeat both cases on the final prompt with an explicit recommendation and an opposing reply.

🔴 **The combined suite has no clean final run** · DoD 3

- Expected: All packages pass together.
- Actual: Three tests failed. All passed in [focused reruns](tests.txt) after two test corrections.
- Comments: Independent review has not taken place.
- Proposed fix: Rerun the complete suite on the final candidate and investigate any recurrence before merging.

## Decisions the agent made

- 🟡 **Ask about shared behavior before widening scope. The first rehearsal silently included bulk archive.** · AC 3

## Walkthrough

### Move the shared-handler question into planning

The request mentions one Archive button. Plan found that Archive selected shares its code, asked once, and recorded the row-only answer before approval. Implement asked zero questions.

| Step | Frame | Caption |
| --- | --- | --- |
| Hand off one change | [task.png](task.png) | The original request describes cancellation on a single row. |
| Resolve scope in Plan | [discovery.png](discovery.png) | The model identifies two paths and asks which should change. |
| Check the answer | [specification.png](specification.png) | The preview preserves immediate bulk archive and collapses the technical handoff. |
| Follow approval into implementation | [run.txt](run.txt) | One planning question, web approval, zero implementation questions. The later Fix step hit the budget. |

## Coverage

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| **AC 1** Trace both paths and ask once about unresolved behavior before implementation, preserving answers through revision. | 🟢 Shown | Scratch run and tests | TASK-7 run 1 preserves A. Revision carryover was tested separately. [View](run.txt) | Unreviewed |
| **AC 2** Show behavior first with technical detail collapsed and legacy plans readable. | 🟢 Shown | Screen and tests | The behavior appears above the technical details. Legacy rendering was checked in tests. [View](specification.png) | Unreviewed |
| **AC 3** Exercise a clear task and a two-path task with an answer contrary to the recommendation. | 🟡 Partly shown | Rehearsal | TASK-8 run 1 asked nothing on the earlier prompt. TASK-7 run 1 lacked a recommendation. [View](run.txt) | Unreviewed |
| **DoD 1** Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed. | 🟢 Shown | Inspection | systemArchitecture.md reflects the plan contract. No repository reorganization. [View](diff.txt) | Unreviewed |
| **DoD 2** Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed. | 🟢 Shown | Inspection | factory-design.md records the preview contract in 79fe470. [View](diff.txt) | Unreviewed |
| **DoD 3** The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes. | 🟡 Partly shown | Tests | Web 409 passed. Core 1412 passed, 4 skipped, 1 failed. Daemon 297 passed, 2 failed. Three failures passed on focused reruns only. [View](tests.txt) | Unreviewed |
| Independent review | ⚪ Not verified | Manual | No independent review of this change. | Pending |

<details>
<summary>Verify and review narrative, costs and files</summary>

## Factory facts

task-budget-spec · `79fe470..b9a90c4` · 15 files changed, 163 insertions(+), 74 deletions(-) · approved and merged on main in 0f3fab2

Combined candidate `9fc8ab5` includes both branches and test corrections. The diff above isolates this task. These are manually assembled records. Factory did not track the cost or duration of this development work.

## Verify write-up

New plans require a behavior summary. The engine carries answers into revisions, the web view keeps older plans readable and Review receives the evidence directory. A fixture was corrected for type checking.

systemArchitecture.md reflects the plan contract. No repository reorganization. factory-design.md records the preview contract in 79fe470.

## Test rerun

[Focused and combined test excerpts](tests.txt)

## Review

No independent reviewer. The status judgments above are the implementer's assessment.

## Captured by factory

[Scratch decision, step costs and questions](run.txt). The review directory correction has prompt-test coverage only.

</details>
