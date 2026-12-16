#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export PIP_CONFIG_FILE="$PWD/.config/pip/pip.conf"
export PATH="$HOME/.local/bin:$PATH"

has() { command -v "$1" >/dev/null 2>&1; }

echo "▸ $(basename "$PWD") — pip index pinned to .config/pip/pip.conf (public PyPI)"

if has uv; then
  echo "✓ uv $(uv --version)"
else
  echo "… installing uv"
  if has brew; then brew install uv
  elif has pipx; then pipx install uv
  else curl -LsSf https://astral.sh/uv/install.sh | sh; fi
  export PATH="$HOME/.local/bin:$PATH"
  has uv || { echo "✗ uv install failed — see https://docs.astral.sh/uv/getting-started/installation/"; exit 1; }
fi

echo "▸ syncing dependencies (uv sync --locked)…"
uv sync --locked

HUB_REPO="https://github.com/EduardBargues/software-factory-example-home-repo"
HOOK_CACHE="${PRE_COMMIT_HOME:-${XDG_CACHE_HOME:-$HOME/.cache}/pre-commit}"
HUB_STAMP="$HOOK_CACHE/factory-hub-v0"
hub_v0="$(git ls-remote "$HUB_REPO" refs/tags/v0 | cut -f1)"
[ -n "$hub_v0" ] || { echo "✗ could not resolve the hub's v0 tag ($HUB_REPO) — check your network"; exit 1; }
if [ "$(cat "$HUB_STAMP" 2>/dev/null)" != "$hub_v0" ]; then
  echo "▸ hub v0 is now ${hub_v0:0:7} — clearing the pre-commit cache so the Shared checks rebuild…"
  uv run pre-commit clean
fi

echo "▸ installing the git hook and building hook environments…"
uv run pre-commit install
uv run pre-commit install --install-hooks
mkdir -p "$HOOK_CACHE"
echo "$hub_v0" > "$HUB_STAMP"

echo "▸ running all hooks once to verify…"
uv run pre-commit run --all-files || echo "⚠ some hooks reported issues above — fix them before committing"

echo "✓ done — 'git commit' in this repo now runs the brakes locally."
