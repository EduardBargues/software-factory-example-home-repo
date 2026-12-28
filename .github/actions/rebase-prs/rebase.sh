#!/usr/bin/env bash

set -euo pipefail

repo="${1:?usage: rebase.sh <owner/repo> [labelled-pr]}"
labelled="${2:-}"
push_url="${PUSH_URL:?PUSH_URL is not set}"

report_conflict() {
  local number="$1" base="$2"
  echo "::warning::#$number conflicts with $base, left untouched"
  gh pr comment "$number" --repo "$repo" \
    --body "\`morning-rebase\`: skipped. Rebasing onto \`$base\` hit a conflict. Please rebase this branch by hand."
}

rebase_pr() {
  local number="$1" head="$2" base="$3" old
  git fetch --quiet --no-tags origin "$head" "$base" || return 1
  old="$(git rev-parse "origin/$head")" || return 1
  if git merge-base --is-ancestor "$old" "origin/$base"; then
    echo "skip #$number ($head has no commits over $base)"
    return 0
  fi
  git checkout --quiet --detach "$old" || return 1
  if ! git rebase "origin/$base"; then
    git rebase --abort || true
    report_conflict "$number" "$base"
    return
  fi
  git push "--force-with-lease=refs/heads/$head:$old" "$push_url" "HEAD:refs/heads/$head" || return 1
  echo "rebased #$number"
}

prs="$(gh api --paginate "repos/$repo/pulls?state=open&per_page=100" | jq -rs --arg labelled "$labelled" '
  add[]
  | select($labelled == "" or .number == ($labelled | tonumber))
  | select(.head.repo.full_name == .base.repo.full_name)
  | "\(.number) \(.head.ref) \(.base.ref)"')"

while read -r number head base <&3; do
  [ -n "$number" ] || continue
  rebase_pr "$number" "$head" "$base" || echo "::warning::#$number was not rebased; see the log above"
done 3<<< "$prs"
