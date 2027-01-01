#!/usr/bin/env bash

skip() {
  echo "::warning::The grading was skipped: $1."
  jq -n --arg commit "$COMMIT" --arg reason "$1" \
    '{result: "skipped", commit: $commit, reason: $reason}' > "$GRADING"
  exit 0
}
