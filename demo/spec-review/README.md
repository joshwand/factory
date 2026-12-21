# One question before implementation

Open **replay.html** offline. Use the arrow keys to move through the four moments. Press Home to reset. These are captures of an actual scratch run, with a scripted operator reply. The inspector example is separate.

1. **Hand off the task.** “A mistaken Archive click can remove a request. I want a chance to cancel.” The request only mentions a row.
2. **Find the decision.** “Factory read the app and found a second button that uses the same code. Should a batch of selected requests also require confirmation?” Pause here.
3. **Approve the scope.** “I chose to keep bulk work fast. The approved specification records that choice before any implementation starts.” Point to the answer, the unchanged bulk behavior and the collapsed technical handoff.
4. **Check the result.** “Cancel leaves all three requests. Confirm removes one. Bulk archive still removes two immediately. The implementer never interrupted me about that decision.” Open **delivered.html** to try both actions. Reload between examples.

For questions, discuss send-back, recovery, abort and follow-up work after the walkthrough. The replay makes no network requests and launches no agents. For a new live rehearsal build the branch, run the repository's scratch launch script, then run `bash demo/spec-review/seed.sh`. That starts a budgeted agent run. Model output can vary.

### Rehearsal record

The two-path task first produced an overbroad plan. The revised scope check produced the question shown here. The operator chose option A. The model gave the tradeoff without explicitly recommending one option. Verify accepted the report on the first submission. Review subsequently looked for the screenshots in the checkout and flagged them missing. The scratch run reached its $0.50 limit during Fix. The screenshots here came from the actual evidence directory. The replay ends at the behavioral evidence and does not claim a successful merge. The follow-up change gives Review the round directory.
