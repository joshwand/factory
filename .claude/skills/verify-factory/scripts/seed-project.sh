#!/usr/bin/env bash
# Creates a scratch Backlog.md project: a git repo on main, backlog init, factory.yml and seed tasks.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

if [ $# -ne 1 ] || [ "$1" = "-h" ] || [ "$1" = "--help" ]; then
  cat <<USAGE
usage: seed-project.sh <new-project-dir>

Creates <new-project-dir> (must not exist) as a git repo on main with Backlog.md statuses $VF_STATUSES,
a CLAUDE.md (copied from scratch-CLAUDE.md next to this script) that tells the verify step to check files with cat, ls and git diff,
factory.yml (models $VF_AGENT_MODEL and review $VF_REVIEW_MODEL, $VF_PER_STEP_TURNS turns per step, per-run cap \$$VF_PER_RUN_USD) and six seed tasks, one per column.
No seed task is assigned to @factory, so no agent run starts. launch.sh calls this; it does not register
the project or start anything.
USAGE
  [ $# -eq 1 ] && exit 0 || exit 2
fi

DIR="$1"
[ ! -e "$DIR" ] || vf_die "$DIR already exists"
mkdir -p "$DIR"
cd "$DIR"
git init -q -b main
git config user.email verify-factory@example.invalid
git config user.name verify-factory
echo "# $(basename "$DIR") (verify-factory scratch project)" > README.md
git add -A
git commit -q -m "init"
backlog init "$(basename "$DIR")" --defaults --integration-mode none >/dev/null
sed -i.bak -E "s/^statuses:.*/statuses: $VF_STATUSES/" backlog/config.yml
rm backlog/config.yml.bak
cat > factory.yml <<YML
statusMap:
  ready: "Up Next"
  active: "In Progress"
  review: "Pending Review"
  done: "Done"
trigger:
  assignee: "@factory"
  status: ready
baseBranch: main
models: { implement: $VF_AGENT_MODEL, review: $VF_REVIEW_MODEL }
budgets: { perRunUsd: $VF_PER_RUN_USD, perStepTurns: $VF_PER_STEP_TURNS, perStepMinutes: $VF_PER_STEP_MINUTES }
YML
cp "$VF_SCRIPTS_DIR/scratch-CLAUDE.md" CLAUDE.md
backlog task create "Seed: write the intro" -s "To Do" --priority low >/dev/null
backlog task create "Seed: plan the release" -s "To Do" --priority high >/dev/null
backlog task create "Seed: queued work, no agent" -s "Up Next" --priority medium >/dev/null
backlog task create "Seed: work in progress" -s "In Progress" --priority high >/dev/null
backlog task create "Seed: waiting for review" -s "Pending Review" --priority medium -d "A task with a description, for the task page." --ac "First criterion" --ac "Second criterion" >/dev/null
backlog task create "Seed: finished" -s "Done" >/dev/null
git add -A
git commit -q -m "seed backlog, factory.yml and CLAUDE.md"
echo "seeded $DIR"
