#!/usr/bin/env bash
set -euo pipefail

hub="$(cd "$(dirname "$0")/.." && pwd)"
command=.venv/bin/mutation-run

if [ -x .venv/bin/python ] && [ ! -x "$command" ]; then
  uv tool install --python .venv/bin/python "$hub"
  ln -sf "$(uv tool dir --bin)/mutation-run" "$command"
fi
