# Evidence for TASK-11: Add a line-count script

## Factory facts

- Branch: factory/TASK-11-r1
- Base commit: 9908594e274e9053227b7e45028abf4783adb956
- Commits: 1
  - 9fa054c Add count-lines.sh script and greeting.txt test file

| Step | State | Duration | Cost |
| --- | --- | --- | --- |
| claim | done | 0.3 s | - |
| worktree | done | 0.1 s | - |
| prepare | done | 0.0 s | - |
| implement | done | 45.8 s | $0.1092 |
| verify | done | 0.0 s | - |

## Verify write-up

Ran count-lines.sh against greeting.txt and with no arguments. (Planted by hand to demonstrate the evidence step; verify does not exist yet.)

## Results

| Item | Result | Artifacts | Note |
| --- | --- | --- | --- |
| AC 1: count-lines.sh greeting.txt prints the line count of greeting.txt | pass | [ac1-basic-test.log](ac1-basic-test.log) | prints 3 for a 3-line file |
| AC 2: count-lines.sh with no argument prints a usage message and exits with status 1 | fail | - | usage message and exit 1; artifact "missing-no-args.log" dropped: the file does not exist; reported as pass but cites no valid artifact |
| AC 3: (no such item in the task) | fail | - | the task has no such item (the report claimed pass: an item the task does not have) |
| check "edge cases": edge cases | pass | [edge-case-tests.log](edge-case-tests.log) | empty and single-line files; artifact "factory/git-log.txt" dropped: the name is reserved for factory |

## Captured by factory

- [factory/git-log.txt](factory/git-log.txt)
- [factory/diffstat.txt](factory/diffstat.txt)
- [factory/git-status.txt](factory/git-status.txt)
