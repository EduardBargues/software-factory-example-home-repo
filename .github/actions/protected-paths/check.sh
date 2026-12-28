#!/usr/bin/env bash

set -euo pipefail

base="${1:?usage: check.sh <base> [head] | check.sh --staged}"
head="${2:-HEAD}"
if [ "$base" = --staged ]; then
  changes=(git diff --cached --name-only --no-renames)
else
  changes=(git log -m --format= --name-only --no-renames "$base..$head")
fi
cd "$(git rev-parse --show-toplevel)"

at_root=(
  .github .pre-commit-config.yaml .config CODING_STANDARDS.md
  .coveragerc .coveragerc.toml .gitleaks.toml .gitleaksignore .importlinter
  .mypy.ini mypy.ini .pytest.ini pytest.ini .pytest.toml pytest.toml setup.cfg tox.ini
  zizmor.yml zizmor.yaml
)
at_any_depth=(.gitattributes .ruff.toml ruff.toml .shellcheckrc shellcheckrc)
below_root=(pyproject.toml)

touched="$("${changes[@]}" -- \
  "${at_root[@]}" \
  "${at_any_depth[@]/#/:(glob)**/}" \
  "${below_root[@]/#/:(glob)*/**/}" | sort -u | sed '/^$/d')"
if [ -n "$touched" ]; then
  printf '%s\n' "$touched"
  if [ "$base" = --staged ]; then
    {
      echo "commit refused: it touches the factory's protected paths, which only a human may change:"
      printf '%s\n' "$touched" | sed 's/^/  - /'
      echo "Leave each path as it is (git restore --staged --worktree --source=HEAD -- <path>),"
      echo "commit the rest, and report that a human has to make this change."
    } >&2
    exit 1
  fi
  echo "the agent's commits touch the factory's protected paths: $(printf '%s' "$touched" | tr '\n' ' ')" >&2
  exit 1
fi
