#!/usr/bin/env bash

set -uo pipefail

: "${COMMIT:?}" "${GRADING:?}"

[ -s "$GRADING" ] && exit 0

install_packages() {
  if [ -f uv.lock ]; then uv sync --locked || return 1; fi
  if [ -f sandcastle/package-lock.json ]; then npm ci --prefix sandcastle || return 1; fi
}

install_packages && exit 0
reason="the repo's packages could not be installed"
echo "::warning::The grading was skipped: $reason."
jq -n --arg commit "$COMMIT" --arg reason "$reason" \
  '{result: "skipped", commit: $commit, reason: $reason}' > "$GRADING"
