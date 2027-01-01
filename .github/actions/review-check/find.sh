#!/usr/bin/env bash

set -euo pipefail

usage="usage: find.sh <owner/repo> <head>"
repo="${1:?$usage}"
head="${2:?$usage}"

runs="$(gh api "repos/$repo/commits/$head/check-runs?check_name=review%20%2F%20verdict")"
count="$(jq '[.check_runs[] | select(.app.slug == "github-actions")] | length' <<< "$runs")"
if [ "$count" -gt 0 ]; then
  echo "reviewed=true"
else
  echo "reviewed=false"
fi
