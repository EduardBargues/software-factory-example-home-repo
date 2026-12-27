#!/usr/bin/env bash

set -euo pipefail

base="${1:?usage: check.sh <base> [head]}"
head="${2:-HEAD}"
repo="$(git rev-parse --show-toplevel)"
hub="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

exec uv run --directory "$hub" --no-project --python '>=3.12' \
  python -m checks.python.check_brake_settings "$repo" "$base" "$head"
