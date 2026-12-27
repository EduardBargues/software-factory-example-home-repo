#!/usr/bin/env bash

set -euo pipefail

repo="${1:?usage: check.sh <owner/repo> <issue-number>}"
issue="${2:?usage: check.sh <owner/repo> <issue-number>}"

gh_error="$(mktemp)"
trap 'rm -f "$gh_error"' EXIT
if ! blockers="$(gh api --paginate \
  "repos/$repo/issues/$issue/dependencies/blocked_by?per_page=100" 2> "$gh_error")"; then
  echo "::error::could not read the ticket's blockers: $(tr '\n' ' ' < "$gh_error")" >&2
  exit 1
fi

open="$(jq -r '.[] | select(.state == "open")
  | "- \(.repository_url | sub(".*/repos/"; ""))#\(.number)"' <<< "$blockers")"
if [ -z "$open" ]; then
  echo "proceed=true"
  exit 0
fi

gh issue comment "$issue" --repo "$repo" --body "⛔ Implement skipped: this ticket has open blockers.

$open

Once they close, remove the \`agent:implement\` label and add it again." > /dev/null
echo "proceed=false"
