---
id: TASK-122.12
title: >-
  Task page should have a requirement input to add, change, split or withdraw a
  requirement
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:37Z'
updated_date: '2026-12-23T03:54:18Z'
labels:
  - web
dependencies:
  - TASK-122.11
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 129000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The reply form takes free text, and factory does not read requirements out of it. The operator needs a control on the page that states a requirement change as such. This is the first of the page controls that write statements; choices and corrections on single problems and decisions are TASK-135, and comments on diff lines and frames are TASK-37. See 'Operator changes to requirements and the task file' in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 On the page of a run awaiting the operator, the operator can add a requirement (choosing acceptance criterion or Definition of Done), change a requirement's text, split one into several, and withdraw one
- [ ] #2 The changes are sent with the send-back and its comment, and a refusal from factory (empty text, several lines, a duplicate, a held or failed task write) is shown with its reason and nothing is lost from the form
- [ ] #3 After the send-back, the page shows the old requirement as replaced or withdrawn and the new ones as not yet judged
- [ ] #4 The flow is driven in a scratch factoryd with headless Playwright: add one requirement, change one and withdraw one, then see the task file and the next round's Coverage reflect them
- [ ] #5 Component tests cover the input's refusals and the request it sends
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T03:12:10Z

---

executor: factory
run: 122
plan: waiting for approval

---

author: factory
created: 2026-12-23T03:54:17Z

---

executor: factory
run: 122
plan: aborted by web

---
<!-- COMMENTS:END -->
