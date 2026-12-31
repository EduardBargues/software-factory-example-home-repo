#!/usr/bin/env bash

set -euo pipefail

export GIT_NO_REPLACE_OBJECTS=1 GIT_GRAFT_FILE=/dev/null/no-grafts

base="${1:?usage: check.sh <base> [head] | check.sh --staged}"
if [ "$base" = --staged ]; then
  changes=(git diff --cached --name-only --no-renames)
  trusted_base=HEAD
  explain() {
    echo "commit refused: it touches the factory's protected paths, which only a human may change:"
    printf '%s\n' "$1" | sed 's/^/  - /'
    echo "Leave each path as it is (git restore --staged --worktree --source=HEAD -- <path>),"
    echo "commit the rest, and report that a human has to make this change."
  }
else
  changes=(git log -m --format= --name-only --no-renames "$base..${2:-HEAD}")
  trusted_base="$base"
  explain() {
    echo "the agent's commits touch the factory's protected paths: $(printf '%s' "$1" | tr '\n' ' ')"
  }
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
home_repo_mark=.github/actions/protected-paths/check.sh
trusted_by_children=(sandcastle checks scripts prompts .claude/skills)
if mark_history="$(git rev-list -1 --full-history --all "$trusted_base" -- "$home_repo_mark" 2>/dev/null)" &&
  [ -z "$mark_history" ]; then
  trusted_by_children=()
fi

touched="$("${changes[@]}" -- \
  "${at_root[@]}" \
  "${at_any_depth[@]/#/:(glob)**/}" \
  "${below_root[@]/#/:(glob)*/**/}" \
  ${trusted_by_children[@]+"${trusted_by_children[@]}"} | sort -u | sed '/^$/d')"
if [ -n "$touched" ]; then
  printf '%s\n' "$touched"
  explain "$touched" >&2
  exit 1
fi
