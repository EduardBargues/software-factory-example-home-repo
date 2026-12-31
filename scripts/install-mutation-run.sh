#!/usr/bin/env bash
set -euo pipefail

hub="$(cd "$(dirname "$0")/.." && pwd)"
commands=(mutation-run grading-budget)

if [ -x .venv/bin/python ] && [ ! -x .venv/bin/grading-budget ]; then
  uv tool install --python .venv/bin/python "$hub"
  for command in "${commands[@]}"; do
    ln -sf "$(uv tool dir --bin)/$command" ".venv/bin/$command"
  done
fi
