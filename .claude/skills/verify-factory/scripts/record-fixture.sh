#!/usr/bin/env bash
# Records the docs-screenshot fixture from real agent runs in a scratch factoryd. Spends about $0.5 to $0.8; run it rarely.
set -uo pipefail
# This run keeps its own state file, so cleanup at exit only ever touches the instance this script started and never
# another verify-factory session of the same checkout (launch.sh refuses when that session's state file exists).
if [ "${VERIFY_FACTORY_STATE+set}" != set ] || [ -e "$VERIFY_FACTORY_STATE" ]; then
  STATE_TMP="$(mktemp -d)"
  export VERIFY_FACTORY_STATE="$STATE_TMP/state.env"
fi
. "$(dirname "$0")/lib.sh"

DEFAULT_FIXTURE_DIR="$VF_REPO/.claude/skills/verify-factory/fixtures/docs"
if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<USAGE
usage: record-fixture.sh [FIXTURE_DIR]      (default $DEFAULT_FIXTURE_DIR)

Launches a scratch factoryd (launch.sh, with a build), runs real Haiku agent runs through it (record-fixture.py: plain,
question, no-criteria left at plan review, blocked), writes the rows, evidence files, project archive and SOURCES.md
into FIXTURE_DIR, and cleans up (cleanup.sh) even on failure. Costs about \$0.5 to \$0.8. The screenshot refresh
(screenshots.sh) does not call this; it replays the committed fixture for free.
USAGE
  exit 0
fi
FIXTURE_DIR="${1:-$DEFAULT_FIXTURE_DIR}"
[ ! -e "$FIXTURE_DIR/rows.json" ] || vf_die "$FIXTURE_DIR already holds a fixture; remove it first to record again"

trap '"$VF_SCRIPTS_DIR/cleanup.sh"; rm -rf "${STATE_TMP:-}"' EXIT
"$VF_SCRIPTS_DIR/launch.sh" || exit 1
python3 "$VF_SCRIPTS_DIR/record-fixture.py" "$FIXTURE_DIR"
