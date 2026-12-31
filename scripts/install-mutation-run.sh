#!/usr/bin/env bash
set -euo pipefail

hub="$(cd "$(dirname "$0")/.." && pwd)"
commands=(mutation-run grading-budget)

[ -x .venv/bin/python ] || exit 0
for command in "${commands[@]}"; do
  if [ ! -x ".venv/bin/$command" ]; then
    uv tool install --python .venv/bin/python "$hub"
    ln -sf "$(uv tool dir --bin)/$command" ".venv/bin/$command"
  fi
done
