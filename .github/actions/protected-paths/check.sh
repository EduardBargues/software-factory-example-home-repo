#!/usr/bin/env bash

set -euo pipefail

base="${1:?usage: check.sh <base> [head]}"
head="${2:-HEAD}"
cd "$(git rev-parse --show-toplevel)"

touched="$(git log --format= --name-only --no-renames "$base..$head" -- \
  .github .pre-commit-config.yaml .config CODING_STANDARDS.md | sort -u | sed '/^$/d')"
if [ -n "$touched" ]; then
  printf '%s\n' "$touched"
  echo "the agent's commits touch the factory's protected paths: $(printf '%s' "$touched" | tr '\n' ' ')" >&2
  exit 1
fi
