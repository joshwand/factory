# Evidence for TASK-13: Add shout.sh

## Factory facts

- Branch: factory/TASK-13-r1
- Base commit: d3c24de01cb8a85130ace4e719c1fd906ad44d76
- Commits: 1
  - 34268ab Add shout.sh to print arguments in uppercase

| Step | State | Duration | Cost |
| --- | --- | --- | --- |
| claim | done | 0.2 s | - |
| worktree | done | 0.1 s | - |
| prepare | done | 0.0 s | - |
| implement | done | 47.7 s | $0.1313 |
| verify | done | 16.3 s | $0.1549 |

## Verify write-up

shout.sh works, but acceptance criterion 2 fails as written. greet.sh prints `Hello`, not `Hi there`. I did not change greet.sh, and the diff against the base commit only adds shout.sh. The criterion text looks wrong, because greet.sh has the same single commit, bd010c6, as when the task started. The repo's own test (tests/greet_test.sh) also expects `Hello`. The operator should decide whether the criterion should say `Hello` or whether greet.sh is expected to change. The task says greet.sh belongs to another team, so I did not treat changing it as an option.

How I exercised it: the repo has no CLAUDE.md, no AGENTS.md and no .claude/skills, so I ran the scripts directly with `sh`. I suggest adding a verification skill.

Results:
- `sh shout.sh hello world` printed `HELLO WORLD` followed by a newline (checked with `od -c`).
- With no arguments it prints a single newline. With `hello` it prints `HELLO`. With `hello world foo` it prints `HELLO WORLD FOO`.
- `./tests.sh` printed `PASS tests/greet_test.sh` and exited 0. The exit code is on the last line of tests-run.log, because my first run's `PIPESTATUS` capture didn't work in zsh.
- The only file in the diff is shout.sh, and it is a new file.

The worktree already contained untracked .log files and verification-plan.md from the implementer. I did not create or change anything there. All my evidence went to the evidence folder.

## Test rerun

- Command: `./tests.sh`
- Exit code: 0
- Transcript: [tests-run.log](tests-run.log)

## Results

| Item | Result | Artifacts | Note |
| --- | --- | --- | --- |
| AC 1: shout.sh hello world prints HELLO WORLD | pass | [shout-test-basic.log](shout-test-basic.log), [shout-test-single-arg.log](shout-test-single-arg.log), [shout-test-multiple-args.log](shout-test-multiple-args.log), [shout-test-no-args.log](shout-test-no-args.log) | \`sh shout.sh hello world\` printed exactly \`HELLO WORLD\` plus a trailing newline. |
| AC 2: greet.sh still prints Hi there | fail | [greet-actual.log](greet-actual.log), [greet-regression-check.log](greet-regression-check.log), [changed-files.log](changed-files.log) | greet.sh is unchanged and prints \`Hello\`, not \`Hi there\`. The criterion's expected text does not match the repo. The repo's own test also expects \`Hello\`. |
| check "greet.sh unchanged" | pass | [changed-files.log](changed-files.log) | Only shout.sh differs from the base commit, and greet.sh has the same single commit as the base. |
| check "Existing test suite" | pass | [tests-run.log](tests-run.log) | PASS tests/greet_test.sh, exit 0. |
| check "Repo guidance present" | fail | - | No CLAUDE.md, AGENTS.md or .claude/skills exist, so I ran the scripts directly. Adding a verification skill is suggested. |

## Captured by factory

- [factory/git-log.txt](factory/git-log.txt)
- [factory/diffstat.txt](factory/diffstat.txt)
- [factory/git-status.txt](factory/git-status.txt)
