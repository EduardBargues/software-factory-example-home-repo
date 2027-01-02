#!/usr/bin/env bash

set -euo pipefail

LABELS="$(cat <<'EOF'
sf:local	1d76db	Owner/provenance: handled by the local sandcastle runner (also marks its verdict)
sf:github	8957e5	Owner/provenance: handled by the cloud runner (stamped by the run)
verdict:easy-call	0e8a16	Explore verdict: well-scoped, ready to implement (inert — no trigger)
verdict:needs-a-human	fbca04	Explore verdict: judgment / ambiguity / not ready (inert — no trigger)
verdict:blocked	b60205	Explore verdict: missing info or a hard blocker (inert — no trigger)
verdict:already-built	6f42c1	Explore verdict: the behaviour already exists; the ticket is closed (inert — no trigger)
review:changes-required	d93f0b	Review verdict: blocking, security or impact finding, or unmet criterion; stays draft (inert)
factory-merged	0e8a16	The factory merged this PR; counts toward the every-tenth human sample (inert)
sample-me	fbca04	Every tenth factory merge: a human reads it after the merge, then removes the label (inert)
EOF
)"

die() { echo "error: $*" >&2; exit 1; }
usage() {
  cat <<'USAGE'
Usage:
  scripts/provision-local-factory-labels.sh <owner/repo> [--dry-run]

Creates the factory's owner, verdict, review-outcome and merge labels, updating drifted ones. Auth is the
caller's own `gh` login (needs write access to the repo's labels).
USAGE
  exit "${1:-0}"
}

REPO=""
DRY_RUN=false
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage 0 ;;
    --dry-run) DRY_RUN=true; shift ;;
    -*) die "unknown flag: $1" ;;
    *) [ -z "$REPO" ] || die "unexpected argument: $1"; REPO="$1"; shift ;;
  esac
done
[ -n "$REPO" ] || usage 1
[[ "$REPO" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || die "repo must be owner/name, got: $REPO"
command -v gh >/dev/null || die "gh CLI not found"

existing="$(gh label list --repo "$REPO" --limit 500 --json name,color,description \
  --jq '.[] | [.name, (.color | ascii_downcase), .description] | @tsv')" \
  || die "could not list labels on $REPO (does it exist, and can your gh login see it?)"

created=0 updated=0 unchanged=0
while IFS=$'\t' read -r name color desc; do
  [ -n "$name" ] || continue
  current="$(printf '%s\n' "$existing" | awk -F'\t' -v n="$name" '$1 == n { print; exit }')"
  if [ -z "$current" ]; then
    action=create
  elif [ "$current" = "$name"$'\t'"$color"$'\t'"$desc" ]; then
    echo "  ok      $name"
    unchanged=$((unchanged + 1))
    continue
  else
    action=update
  fi
  if $DRY_RUN; then
    echo "  would $action  $name"
  elif [ "$action" = create ]; then
    gh label create "$name" --repo "$REPO" --color "$color" --description "$desc" >/dev/null
    echo "  created $name"
  else
    gh label edit "$name" --repo "$REPO" --color "$color" --description "$desc" >/dev/null
    echo "  updated $name"
  fi
  if [ "$action" = create ]; then created=$((created + 1)); else updated=$((updated + 1)); fi
done <<<"$LABELS"

if $DRY_RUN; then
  echo "==> local-factory labels on $REPO: would create $created, update $updated; $unchanged unchanged (dry run)"
else
  echo "==> local-factory labels on $REPO: created $created, updated $updated, $unchanged unchanged"
fi
