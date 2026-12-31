#!/usr/bin/env bash

set -uo pipefail

: "${COMMIT:?}" "${GRADING:?}"

[ -s "$GRADING" ] && exit 0

install_packages() {
  if [ -f uv.lock ]; then uv sync --locked || return 1; fi
  if [ -f sandcastle/package-lock.json ]; then npm ci --prefix sandcastle || return 1; fi
}

. "$(dirname "$0")/skip.sh"

install_packages || skip "the repo's packages could not be installed"
