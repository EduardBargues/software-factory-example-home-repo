#!/usr/bin/env bash
# provision-local-factory-labels.sh — create the labels the LOCAL factory needs, idempotently.
#
# The ONE shared definition (home-repo #38) of the local factory's owner + verdict labels:
#   owner axis (ADR-0006):  sf:local, sf:github
#   verdict value (T5):     verdict:easy-call, verdict:needs-a-human, verdict:blocked
# Called by scripts/new-factory-repo.sh (new repos) and setup-local-factory.sh (#39); run it by
# hand to bring an existing repo up to date. Names/colors/descriptions are the ones piloted on
# grill-bot (wayfinder T5 #53) — edit them HERE only.
#
# Idempotent: a missing label is created, a drifted one (color/description) is updated, a matching
# one is left alone — so a second run makes no writes. The `agent:*` stage labels are NOT handled
# here (new-factory-repo.sh mirrors those from the reference repo).
#
# Usage:
#   scripts/provision-local-factory-labels.sh <owner/repo> [--dry-run]
#
# Auth: the caller's own `gh` login (needs write access to the repo's labels). No token handling.

set -euo pipefail

# name <TAB> color <TAB> description   — the single source of truth.
LABELS="$(cat <<'EOF'
sf:local	1d76db	Owner/provenance: handled by the local sandcastle runner (also marks its verdict)
sf:github	8957e5	Owner/provenance: handled by the cloud runner (stamped by the run)
verdict:easy-call	0e8a16	Explore verdict: well-scoped, ready to implement (inert — no trigger)
verdict:needs-a-human	fbca04	Explore verdict: judgment / ambiguity / too big (inert — no trigger)
verdict:blocked	b60205	Explore verdict: missing info or a hard blocker (inert — no trigger)
EOF
)"

die() { echo "error: $*" >&2; exit 1; }
usage() { sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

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
# Validate the repo slug before passing it anywhere (owner/name, GitHub's allowed characters).
[[ "$REPO" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || die "repo must be owner/name, got: $REPO"
command -v gh >/dev/null || die "gh CLI not found"

# Current labels as name<TAB>color<TAB>description (colors lowercased for comparison).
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
