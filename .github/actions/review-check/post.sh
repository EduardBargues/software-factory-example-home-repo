#!/usr/bin/env bash

set -euo pipefail

usage="usage: post.sh <owner/repo> <pr-head> <run-url>"
repo="${1:?$usage}"
pr_head="${2:?$usage}"
run_url="${3:?$usage}"

head="$pr_head"
conclusion=failure
case "${OUTCOME:-}" in
  review-ready)
    conclusion=success
    head="${REVIEWED_HEAD:-$pr_head}"
    title="The review passed: ${DETAIL:-}"
    ;;
  review-blocked)
    head="${REVIEWED_HEAD:-$pr_head}"
    title="The review requires changes"
    ;;
  failure) title="The review failed: ${DETAIL:-see the run log}" ;;
  *) title="The review didn't finish" ;;
esac

summary="$title"
if [ "$conclusion" != success ]; then
  summary="$title. The PR can't merge until a review passes. Label the PR \`agent:review\` to run the review again."
fi

gh api --method POST "repos/$repo/check-runs" \
  -f name="review / verdict" \
  -f head_sha="$head" \
  -f status=completed \
  -f conclusion="$conclusion" \
  -f details_url="$run_url" \
  -f "output[title]=$title" \
  -f "output[summary]=$summary" > /dev/null
echo "conclusion=$conclusion"
