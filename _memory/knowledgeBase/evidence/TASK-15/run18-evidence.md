# Evidence for TASK-14: Add whisper.sh

## Factory facts

- Branch: factory/TASK-14-r1
- Base commit: 204bd2038055ccfd4d226165f118d76acb44ac9a
- Commits: 1
  - 0becdd6 Add whisper.sh to print arguments in lowercase

| Step | State | Duration | Cost |
| --- | --- | --- | --- |
| claim | done | 0.3 s | - |
| worktree | done | 0.2 s | - |
| prepare | done | 0.0 s | - |
| implement | asked | 18.4 s | $0.0500 |
| implement | done | 45.3 s | $0.1280 |
| verify | done | 12.2 s | $0.1007 |

## Verify write-up

whisper.sh works and greet.sh is untouched. Acceptance criterion 2 is false as written, though: greet.sh has always printed `Hello`, never `Good morning`.

**How I checked.** The repo has no CLAUDE.md, AGENTS.md or verification skill, so I worked from the code and `tests.sh`. I ran the scripts directly (`manual.log`), compared greet.sh with the base commit (`greet-base.log`), and reran `./tests.sh` (`tests.log`, exit 0, both tests PASS). I suggest adding a verification skill or short guidance to the repo.

**Criterion 1.** `./whisper.sh HELLO World` printed `hello world`.

**Criterion 2.** `./greet.sh` prints `Hello`. At base commit 204bd20 it printed `Hello` too, so there is no regression, and `git diff` for greet.sh is empty. The string "Good morning" appears nowhere in the code, only in the task text and the plan. The implementer's plan quietly rewrote the expectation to "unchanged output", which is a different requirement from the one written. I'm marking this as fail because the literal wording can't be met without changing greet.sh, which the task forbids. The operator needs to decide whether the criterion should read `Hello`.

**Not verified.** The edge cases listed in the implementer's plan (empty arguments, special characters) were not rerun.

## Test rerun

- Command: `./tests.sh`
- Exit code: 0
- Transcript: [tests.log](tests.log)

## Results

| Item | Result | Artifacts | Note |
| --- | --- | --- | --- |
| AC 1: whisper.sh HELLO World prints hello world | pass | [manual.log](manual.log) | ./whisper.sh HELLO World printed 'hello world'. |
| AC 2: greet.sh still prints Good morning | fail | [manual.log](manual.log), [greet-base.log](greet-base.log) | greet.sh prints 'Hello', not 'Good morning'. It is byte-identical to base, and 'Good morning' appears nowhere in the code. The criterion as written cannot be met without editing greet.sh, which is forbidden. |
| check "greet.sh unchanged" | pass | [greet-base.log](greet-base.log) | git diff against base for greet.sh is empty. The only new files are whisper.sh and tests/whisper_test.sh. |
| check "Existing test suite" | pass | [tests.log](tests.log) | greet_test.sh and whisper_test.sh both PASS. |
| check "Repo working agreements" | fail | - | The repo has no CLAUDE.md or AGENTS.md. This is a failure on the evidence rule only, since no artifact is cited. No rule exists to violate.; reported as pass but cites no valid artifact |

## Captured by factory

- [factory/git-log.txt](factory/git-log.txt)
- [factory/diffstat.txt](factory/diffstat.txt)
- [factory/git-status.txt](factory/git-status.txt)
