#!/usr/bin/env bash
set -euo pipefail

hub="$(cd "$(dirname "$0")/.." && pwd)"
commands=(mutation-run grading-budget)

[ -x .venv/bin/python ] || exit 0
missing=()
for command in "${commands[@]}"; do
  [ -x ".venv/bin/$command" ] || missing+=("$command")
done
[ "${#missing[@]}" -gt 0 ] || exit 0
uv tool install --python .venv/bin/python "$hub"
for command in "${missing[@]}"; do
  ln -sf "$(uv tool dir --bin)/$command" ".venv/bin/$command"
done
