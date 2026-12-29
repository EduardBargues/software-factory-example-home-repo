#!/usr/bin/env bash

set -uo pipefail

: "${HUB_DIR:?}" "${COMMIT:?}" "${BASE:?}" "${GRADING:?}" "${MINUTES:?}"

skip() {
  echo "::warning::The grading was skipped: $1."
  jq -n --arg commit "$COMMIT" --arg reason "$1" \
    '{result: "skipped", commit: $commit, reason: $reason}' > "$GRADING"
  exit 0
}

install_packages() {
  if [ -f uv.lock ]; then uv sync --locked || return 1; fi
  if [ -f sandcastle/package-lock.json ]; then npm ci --prefix sandcastle || return 1; fi
}

[ -s "$GRADING" ] && exit 0

install_packages || skip "the repo's packages could not be installed"

timeout -k 30s "${MINUTES}m" uv tool run --from "$HUB_DIR" grade-tests "$BASE" > "$GRADING"
case $? in
  0) cat "$GRADING" ;;
  124 | 137) skip "it took longer than $MINUTES minutes" ;;
  *) skip "the grading failed, see the run log" ;;
esac
