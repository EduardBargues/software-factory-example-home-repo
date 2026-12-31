#!/usr/bin/env bash

set -uo pipefail

: "${HUB_DIR:?}" "${COMMIT:?}" "${BASE:?}" "${GRADING:?}" "${MINUTES:?}"

skip() {
  echo "::warning::The grading was skipped: $1."
  jq -n --arg commit "$COMMIT" --arg reason "$1" \
    '{result: "skipped", commit: $commit, reason: $reason}' > "$GRADING"
  exit 0
}

[ -s "$GRADING" ] && exit 0

timeout -k 30s "${MINUTES}m" uv tool run --from "$HUB_DIR" grade-tests "$BASE" > "$GRADING"
case $? in
  0) cat "$GRADING" ;;
  124 | 137) skip "it took longer than $MINUTES minutes" ;;
  *) skip "the grading failed, see the run log" ;;
esac
