#!/usr/bin/env bash
set -euo pipefail

hook="${1:?usage: install-protected-paths-hook.sh <pre-commit hook>}"
hub="$(cd "$(dirname "$0")/.." && pwd)"

brakes="$(tail -n +2 "$hook")"
{
  head -n 1 "$hook"
  printf 'bash %q --staged > /dev/null || exit 1\n' "$hub/.github/actions/protected-paths/check.sh"
  printf '%s\n' "$brakes"
} > "$hook.new"
cat "$hook.new" > "$hook"
rm "$hook.new"
