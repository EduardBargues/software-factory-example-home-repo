#!/usr/bin/env bash

set -uo pipefail

: "${HUB_DIR:?}" "${COMMIT:?}" "${BASE:?}" "${GRADING:?}"

[ -s "$GRADING" ] && exit 0

size="$(uv tool run --from "$HUB_DIR" grading-budget "$BASE")"
counted=$?
[ -n "$size" ] || counted=2
case $counted in
  0) echo "$size" ;;
  1)
    echo "::error::$size"
    jq -n --arg commit "$COMMIT" --arg reason "$size" \
      '{result: "too-big", commit: $commit, reason: $reason}' > "$GRADING"
    ;;
  *) echo "::warning::The PR's size could not be counted, so it is graded anyway." ;;
esac
