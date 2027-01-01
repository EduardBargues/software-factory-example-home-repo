#!/usr/bin/env bash

set -euo pipefail

OWNER="EduardBargues"
STACK=""
DESCRIPTION=""
DEST_DIR=""
DRY_RUN=false
LOCAL_ONLY=false
NAME=""

die() { echo "error: $*" >&2; exit 1; }
usage() {
  cat <<'USAGE'
Usage:
  scripts/new-factory-repo.sh <name> --stack <stack> [--owner O] [--description "..."]
                              [--dir PATH] [--local-only] [--dry-run]

  --stack       the stack template to start from: a directory under templates/ (python)
  --dir         where to create the repo (default: ../<name>, next to the hub)
  --local-only  scaffold and commit locally; skip GitHub (create, push, protection, settings, labels)

Example:
  scripts/new-factory-repo.sh software-factory-example-grill-bot --stack python \
    --description "Slack grilling bot for the software factory."
USAGE
  exit "${1:-0}"
}

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage 0 ;;
    --owner) OWNER="$2"; shift 2 ;;
    --stack) STACK="$2"; shift 2 ;;
    --description) DESCRIPTION="$2"; shift 2 ;;
    --dir) DEST_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    --local-only) LOCAL_ONLY=true; shift ;;
    -*) die "unknown flag: $1" ;;
    *) [ -z "$NAME" ] || die "unexpected argument: $1"; NAME="$1"; shift ;;
  esac
done
[ -n "$NAME" ] || usage 1
[ -n "$STACK" ] || die "--stack is required (one of: $(ls "$(dirname "${BASH_SOURCE[0]}")/../templates" | paste -sd, -))"
[ -z "$DESCRIPTION" ] && DESCRIPTION="A factory child repo ($NAME)."

valid_slug='^[A-Za-z0-9._-]+$'
[[ "$NAME" =~ $valid_slug ]] || die "invalid repo name: $NAME"
[[ "$OWNER" =~ $valid_slug ]] || die "invalid owner: $OWNER"
[[ "$DESCRIPTION" != *$'\n'* ]] || die "the description must be one line"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HUB_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TEMPLATE_DIR="$HUB_DIR/templates/$STACK"
[ -n "$DEST_DIR" ] || DEST_DIR="$(cd "$HUB_DIR/.." && pwd)/$NAME"
PKG="$(printf '%s' "$NAME" | sed 's/^software-factory-example-//; s/[^a-zA-Z0-9]/_/g')"

[ -d "$TEMPLATE_DIR" ] || die "no stack template at templates/$STACK"
[ "$STACK" = "python" ] || die "stack '$STACK' has a template but no scaffold steps yet"
command -v git >/dev/null || die "git not found"
command -v uv >/dev/null || die "uv not found (https://docs.astral.sh/uv/)"
[ ! -e "$DEST_DIR" ] || die "destination already exists: $DEST_DIR"
if ! $LOCAL_ONLY; then
  command -v gh >/dev/null || die "gh CLI not found"
  export GH_TOKEN="${GH_TOKEN:-$(gh auth token 2>/dev/null || true)}"
  [ -n "$GH_TOKEN" ] || die "not logged in to gh (run: gh auth login)"
  if gh repo view "$OWNER/$NAME" >/dev/null 2>&1; then die "repo $OWNER/$NAME already exists"; fi
fi
HUB_REF="$(git -C "$HUB_DIR" rev-parse HEAD)"

echo "==> New factory repo"
echo "    name:        $OWNER/$NAME"
echo "    stack:       $STACK"
echo "    package:     $PKG"
echo "    directory:   $DEST_DIR"
echo "    hub pin:     $HUB_REF"
echo "    local-only:  $LOCAL_ONLY"
echo "    dry-run:     $DRY_RUN"
echo

run() { if $DRY_RUN; then echo "+ $*"; else "$@"; fi; }

sed_escape() { printf '%s' "$1" | LC_ALL=C sed -e 's/[\\|&]/\\&/g'; }

fill_placeholders() {
  local name desc owner
  name="$(sed_escape "$NAME")"; owner="$(sed_escape "$OWNER")"; desc="$(sed_escape "$DESCRIPTION")"
  find "$DEST_DIR" -type f -not -path '*/.git/*' -print0 | while IFS= read -r -d '' file; do
    LC_ALL=C sed -e "s|@@NAME@@|$name|g" -e "s|__PKG__|$PKG|g" -e "s|@@OWNER@@|$owner|g" \
        -e "s|@@DESC@@|$desc|g" -e "s|@@HUBREF@@|$HUB_REF|g" "$file" >"$file.tmp"
    chmod "$(stat -f '%Lp' "$file" 2>/dev/null || stat -c '%a' "$file")" "$file.tmp"
    mv "$file.tmp" "$file"
  done
  find "$DEST_DIR" -depth -name '*__PKG__*' -not -path '*/.git/*' | while IFS= read -r path; do
    mv "$path" "${path//__PKG__/$PKG}"
  done
}

echo "==> 0. Scaffold from templates/$STACK"
run mkdir -p "$DEST_DIR"
run cp -pR "$TEMPLATE_DIR/." "$DEST_DIR/"
if ! $DRY_RUN; then fill_placeholders; fi

echo "==> 0a. Seed the local factory (.sandcastle/: start.sh, .gitignore, README.md; ADR-0010)"
run mkdir -p "$DEST_DIR/.sandcastle"
run cp -pR "$HUB_DIR/sandcastle/seed/." "$DEST_DIR/.sandcastle/"
echo "        -> a dev runs the local factory with a single command: ./.sandcastle/start.sh"

echo "==> 0b. Lockfile, Lint baseline, commit"
run bash -c "cd '$DEST_DIR' && uv lock -q"
run git -C "$DEST_DIR" init -q -b main
run git -C "$DEST_DIR" add -A
run bash -c "cd '$DEST_DIR' && uv run -q --project '$HUB_DIR' check-comments --init"
run git -C "$DEST_DIR" add -A
run git -C "$DEST_DIR" commit -q -m "Scaffold factory child repo from the $STACK stack template"

if $LOCAL_ONLY; then
  echo
  echo "==> DONE (local only): $DEST_DIR. Nothing was created on GitHub."
  exit 0
fi

echo "==> 0c. Create and push"
run gh repo create "$OWNER/$NAME" --public --source="$DEST_DIR" --remote=origin --push --description "$DESCRIPTION"

echo "==> 1. Branch protection (require 'brakes', 'tests / gaps' and 'review / verdict' (posted by GitHub Actions) strict, PRs, enforce admins, no force-push/delete)"
run gh api -X PUT "repos/$OWNER/$NAME/branches/main/protection" \
  --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "checks": [
      { "context": "brakes" },
      { "context": "tests / gaps" },
      { "context": "review / verdict", "app_id": 15368 }
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF

echo "==> 1a. Repo settings (delete a PR's branch on merge)"
run gh api -X PATCH "repos/$OWNER/$NAME" -F delete_branch_on_merge=true --silent

echo "==> 2. Factory labels"
while IFS='|' read -r label color desc; do
  run gh label create "$label" --repo "$OWNER/$NAME" --color "$color" --description "$desc" --force
done <<'LABELS'
agent:explore|1f6feb|Read-only: a run investigates this issue and posts a ~20-line verdict
agent:implement|2da44e|Build this ticket: a run opens a draft PR (explore applies it on an easy-call verdict)
agent:review|8250df|Automated review: a run reviews the PR, fixes what it can, leaves judgment calls
agent:rebase|5319e7|Rebase this PR onto its base now (on-demand morning-rebase)
agent:grill-with-docs|d4c5f9|Request a grilling session (grill-bot picks this up)
LABELS
run "$SCRIPT_DIR/provision-local-factory-labels.sh" "$OWNER/$NAME"
run gh label delete wontfix --repo "$OWNER/$NAME" --yes || echo "warning: could not delete the default wontfix label; delete it by hand" >&2

cat <<EOF

==> DONE (mechanical steps). Remaining — need a human:

  3. Secrets (run the wizard in the new repo):
       cd $DEST_DIR && ./scripts/mint-factory-pat.sh     # FACTORY_PAT (this repo only)
     Claude credential (ADR-0014): the subscription token is the default. Run 'claude setup-token', then:
       gh secret set CLAUDE_CODE_OAUTH_TOKEN -R $OWNER/$NAME

  4. Only if the repo opts in to federation (gh variable set CLAUDE_AUTH -R $OWNER/$NAME --body federation):
     set the Anthropic WIF secrets (the same values as the other child repos if reusing the rule):
       ANTHROPIC_FEDERATION_RULE_ID ANTHROPIC_ORGANIZATION_ID ANTHROPIC_SERVICE_ACCOUNT_ID ANTHROPIC_WORKSPACE_ID
     and point a rule at the new repo's immutable OIDC subject:
       gh api repos/$OWNER/$NAME --jq '{owner_id: .owner.id, repo_id: .id}'
     Then broaden an existing rule's subject prefix OR add a dedicated rule
     (subject prefix: repo:$OWNER@<owner_id>/$NAME@<repo_id>) and set ANTHROPIC_FEDERATION_RULE_ID.
     Verify in the Anthropic Console activity log: outcome: success.

  5. AWS OIDC (only if this repo deploys): parked with the Terraform child (ADR-0013); wire it by hand.

  6. Wire into the hub — add to $HUB_DIR/CLAUDE.md, GLOSSARY-MAP.md and site/child-repos.ts:
       - **$NAME** — $DESCRIPTION Path: \`../$NAME\`. Clone from https://github.com/$OWNER/$NAME.git if missing.

  7. Smoke test — open a trivial issue ("add a line to the README") and apply agent:explore.
     On an easy-call verdict, confirm it chains to implement, review and a ready PR on its own. Then close it.
EOF
