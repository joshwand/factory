#!/usr/bin/env bash
# Adds a task to the scratch project that makes factoryd start an agent run. This is the only script that can spend money.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

KIND="${1:-}"
case "$KIND" in
  question|blocked|plain|no-criteria) ;;
  -h|--help|"")
    cat <<USAGE
usage: seed-agent-task.sh question|blocked|plain|no-criteria

plain     Creates 'Write hello.txt' in Up Next for @factory: write hello.txt containing the word hello. It never asks
          the operator, so the run goes plan approval, implement, verify, review, awaiting-human. About \$0.1 to \$0.5.
no-criteria Creates 'Add a greeting file' in Up Next for @factory: a description and no acceptance criteria, so the plan
          step proposes some. Same cost as plain until the plan is approved; abort the run to stop spending.
question  Creates 'Pick the project slogan' in Up Next, assigned to @factory. Its text says the slogan wording is the
          operator's decision and is not written anywhere, so the implement step asks and the run reaches
          awaiting-human. Spends agent money: about \$0.07 to \$0.20 with $VF_AGENT_MODEL (the project caps a run at \$$VF_PER_RUN_USD).
blocked   Adds a failing worktree.setup command to the scratch factory.yml (committed on main), then creates
          'Setup that fails' in Up Next for @factory. The run ends blocked before any agent step starts, so it
          costs \$0.00.
Needs a running scratch factoryd (launch.sh). Then run: drive.py journey agent-question | blocked-run
USAGE
    [ -n "$KIND" ] && exit 0 || exit 2 ;;
  *) echo "unknown kind '$KIND'" >&2; exit 2 ;;
esac

vf_load_state
cd "$PROJECT"
if [ "$KIND" = blocked ]; then
  printf 'worktree:\n  setup:\n    - "echo setup-failing-on-purpose >&2; exit 3"\n' >> factory.yml
  git add factory.yml
  git commit -q -m "verify-factory: failing worktree.setup"
  sleep 2   # let the watcher reload factory.yml before the task becomes ready
  TITLE="Setup that fails"
  BODY="Any change. The run never reaches the agent because worktree setup fails."
elif [ "$KIND" = no-criteria ]; then
  TITLE="Add a greeting file"
  BODY="Create greeting.txt in the repo root containing a one-line friendly greeting, and make sure the file ends with a newline."
elif [ "$KIND" = plain ]; then
  TITLE="Write hello.txt"
  BODY="Create hello.txt in the repo root containing the single word hello."
else
  TITLE="Pick the project slogan"
  BODY="Write slogan.txt containing the project slogan. The wording of the slogan is the operator's decision and is not written anywhere in this repo, so ask the operator for it before writing the file."
fi
if [ "$KIND" = plain ]; then
  backlog task create "$TITLE" -s "Up Next" -a "@factory" -d "$BODY" --ac "hello.txt exists in the repo root" --ac "hello.txt contains the word hello" >/dev/null
else
  backlog task create "$TITLE" -s "Up Next" -a "@factory" -d "$BODY" >/dev/null
fi
git add -A
git commit -q -m "verify-factory: seed agent task '$TITLE'"
echo "created '$TITLE' in Up Next for @factory; factoryd picks it up from the watcher"
