#!/usr/bin/env bash
# Prints the state file path for this checkout (VERIFY_FACTORY_STATE when set). Use: . "$(scripts/state-path.sh)"
set -euo pipefail
. "$(dirname "$0")/lib.sh"
echo "$VF_STATE_FILE"
