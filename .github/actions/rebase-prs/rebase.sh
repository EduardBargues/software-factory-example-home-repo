#!/usr/bin/env bash

set -euo pipefail

repo="${1:?usage: rebase.sh <owner/repo> [labelled-pr]}"
labelled="${2:-}"
push_url="${PUSH_URL:?PUSH_URL is not set}"

report_conflict() {
  local number="$1" base="$2" size="$3" body
  if [ "$size" -gt 1 ]; then
    body="\`morning-rebase\`: skipped this PR's whole PR stack. Rebasing #$number onto \`$base\` hit a conflict. Please rebase the PR stack by hand."
  else
    body="\`morning-rebase\`: skipped. Rebasing onto \`$base\` hit a conflict. Please rebase this branch by hand."
  fi
  echo "::warning::#$number conflicts with $base, left untouched"
  gh pr comment "$number" --repo "$repo" --body "$body"
}

rebase_together() {
  local size=$(($# / 3)) onto="" number head base old names="" leases=() refs=()
  while [ $# -gt 0 ]; do
    number="$1" head="$2" base="$3"
    shift 3
    git fetch --quiet --no-tags origin "$head" "$base" || return 1
    old="$(git rev-parse "origin/$head")" || return 1
    if git merge-base --is-ancestor "$old" "origin/$base"; then
      echo "skip #$number ($head has no commits over $base)"
      return 0
    fi
    git checkout --quiet --detach "$old" || return 1
    if ! git rebase --onto "${onto:-origin/$base}" "origin/$base"; then
      git rebase --abort || true
      report_conflict "$number" "$base" "$size"
      return
    fi
    onto="$(git rev-parse HEAD)" || return 1
    leases+=("--force-with-lease=refs/heads/$head:$old")
    refs+=("$onto:refs/heads/$head")
    names="$names #$number"
  done
  git push --atomic "${leases[@]}" "$push_url" "${refs[@]}" || return 1
  echo "rebased$names"
}

groups="$(gh api --paginate "repos/$repo/pulls?state=open&per_page=100" | jq -rs --arg labelled "$labelled" '
  add
  | group_by(if .stack then "stack \(.stack.number)" else "pr \(.number)" end)[]
  | select($labelled == "" or any(.number == ($labelled | tonumber)))
  | select(all(.head.repo.full_name == .base.repo.full_name))
  | sort_by(.stack.position)
  | map("\(.number) \(.head.ref) \(.base.ref)")
  | join(" ")')"

while read -r -a prs <&3; do
  [ "${#prs[@]}" -gt 0 ] || continue
  rebase_together "${prs[@]}" || echo "::warning::#${prs[0]} was not rebased; see the log above"
done 3<<< "$groups"
