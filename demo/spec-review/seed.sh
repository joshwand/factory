#!/bin/bash
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../.."
. .claude/skills/verify-factory/scripts/lib.sh
vf_load_state
vf_guard_home "$FACTORY_HOME"
cd "$PROJECT"
test ! -e index.html || { echo 'Use a fresh scratch project.'; exit 1; }
cp "$here"/sample/{index.html,CLAUDE.md} .
git add index.html CLAUDE.md
git commit -qm 'Seed Dispatch request queue'
backlog task create 'Confirm before archiving a request' -s 'Up Next' -a @factory -d 'When I click Archive on a request row, ask for confirmation so I can back out of a mistaken click.' --ac 'Cancelling leaves the request in the queue.' --ac 'Confirming removes the request and shows the archived count.'
