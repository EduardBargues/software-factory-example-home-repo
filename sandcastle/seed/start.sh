#!/usr/bin/env bash
# start.sh — one command to run this repo's local factory. Zero prior knowledge needed.
#
#   ./.sandcastle/start.sh            # set everything up (idempotent) and start the poller
#   ./.sandcastle/start.sh --once     # one pass and exit     (flags pass through to `poll`)
#   ./.sandcastle/start.sh --setup    # set up only; don't start the poller
#
# It checks the factory is in place and installs what's missing, then runs the runner:
#   1. tools        git, Node >= 20.12, gh (logged in), and — only if a token must be minted — claude
#   2. credential   a sandbox token in .sandcastle/.env (the Seatbelt sandbox can't use your Keychain)
#   3. the seed     fetched from the hub if absent; the engine itself is pulled on first run
#   4. launch       node .sandcastle/sandcastle.mjs poll
#
# Re-run it any time — every step is a no-op once satisfied. It never commits, never prints your
# token, and installs nothing without asking.

set -euo pipefail

# Hub location + ref for self-healing the seed (matches sandcastle.mjs; overridable for testing).
HUB_REPO="${FACTORY_HUB_REPO:-https://github.com/EduardBargues/software-factory-example-home-repo.git}"
HUB_REF="${FACTORY_HUB_REF:-v0}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"  # this repo's .sandcastle/
ENV_FILE="$HERE/.env"
SEED="$HERE/sandcastle.mjs"

# --- pretty output (plain if not a TTY) ------------------------------------------------------
if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; C=$'\033[36m'; Z=$'\033[0m'
else B=''; G=''; Y=''; R=''; C=''; Z=''; fi
step() { printf '\n%s==>%s %s%s%s\n' "$C" "$Z" "$B" "$*" "$Z"; }
ok()   { printf '  %s✓%s %s\n' "$G" "$Z" "$*"; }
warn() { printf '  %s!%s %s\n' "$Y" "$Z" "$*"; }
die()  { printf '\n%serror:%s %s\n' "$R" "$Z" "$*" >&2; exit 1; }

# --- arg handling ----------------------------------------------------------------------------
SETUP_ONLY=false
POLL_ARGS=()
for a in "$@"; do
  case "$a" in
    --setup|--setup-only) SETUP_ONLY=true ;;
    -h|--help) sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) POLL_ARGS+=("$a") ;;  # --once / --interval N / --repo o/n → straight through to `poll`
  esac
done

printf '%s%sLocal software factory — setup & launch%s\n' "$B" "$C" "$Z"

# The runner sandboxes the agent with macOS Seatbelt, so it runs on macOS only.
[ "$(uname -s)" = "Darwin" ] || die "The local factory runner uses the macOS Seatbelt sandbox — it runs on macOS only (you're on $(uname -s))."

# --- 1. tools --------------------------------------------------------------------------------
step "1/4  Checking tools"

# Offer a Homebrew install for a missing tool; otherwise print the manual step. Never silent.
offer_install() { # $1=command  $2=brew-formula  $3=manual-hint
  if command -v brew >/dev/null 2>&1; then
    printf '  '; read -r -p "${Y}!${Z} $1 is missing. Install it with Homebrew now? [y/N] " ans || ans=""
    case "$ans" in [yY]*) brew install "$2" || die "brew install $2 failed — install $1 manually: $3" ;;
                   *) die "$1 is required. Install it and re-run: $3" ;; esac
  else
    die "$1 is required but not installed. Install it and re-run: $3"
  fi
}

command -v git >/dev/null 2>&1 || offer_install git git "https://git-scm.com/downloads (or: xcode-select --install)"
ok "git $(git --version | awk '{print $3}')"

# Node >= 20.12 (the sandcastle engine and its deps require it).
node_ge_2012() {
  local v major minor
  v="$(node -v 2>/dev/null)" || return 1
  v="${v#v}"; major="${v%%.*}"; minor="${v#*.}"; minor="${minor%%.*}"
  [ "${major:-0}" -gt 20 ] || { [ "${major:-0}" -eq 20 ] && [ "${minor:-0}" -ge 12 ]; }
}
if ! command -v node >/dev/null 2>&1; then
  offer_install node node "https://nodejs.org (LTS >= 20.12) or: brew install node"
fi
node_ge_2012 || die "Node $(node -v) is too old — the runner needs >= 20.12. Upgrade (e.g. 'brew upgrade node' or nvm) and re-run."
ok "node $(node -v)"

command -v gh >/dev/null 2>&1 || offer_install gh gh "https://cli.github.com or: brew install gh"
ok "gh $(gh --version | head -1 | awk '{print $3}')"

if ! gh auth status >/dev/null 2>&1; then
  warn "gh is not logged in — the runner reads and labels issues via gh."
  gh auth login || die "gh login did not complete. Run 'gh auth login' and re-run."
fi
ok "gh is authenticated"

# --- 2. credential ---------------------------------------------------------------------------
step "2/4  Sandbox credential"
# The Seatbelt sandbox gets a fresh \$HOME and can't read your macOS Keychain, so your interactive
# 'claude' login does NOT carry in — the runner needs a token in the environment / in .env.
if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}${ANTHROPIC_API_KEY:-}" ]; then
  ok "A credential is already set in your shell environment — using that."
elif [ -f "$ENV_FILE" ] && grep -qE '^(CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY)=.+' "$ENV_FILE"; then
  ok "A credential is already saved in .sandcastle/.env."
else
  warn "No sandbox credential yet. The sandbox needs its own token (your Keychain login can't cross in)."
  if command -v claude >/dev/null 2>&1; then
    printf '  Minting a subscription token now — follow the browser prompt, then copy the token it prints.\n'
    printf '  (Prefer an API key instead? Press Ctrl-C, put ANTHROPIC_API_KEY in %s, and re-run.)\n' ".sandcastle/.env"
    claude setup-token || warn "claude setup-token did not finish cleanly — paste the token below if you have it."
  else
    warn "The 'claude' CLI isn't installed, so I can't mint a token for you."
    printf '  Get one with "claude setup-token" on a machine that has it, or use an Anthropic API key.\n'
  fi
  printf '  Paste the token (input hidden), or press Enter to abort: '
  read -rs TOKEN; echo
  [ -n "$TOKEN" ] || die "No token entered. Re-run when you have one."
  ( umask 077
    printf '# Sandbox credential — gitignored, per-dev. NEVER commit. Sourced by the runner.\n' > "$ENV_FILE"
    printf 'CLAUDE_CODE_OAUTH_TOKEN=%s\n' "$TOKEN" >> "$ENV_FILE" )
  chmod 600 "$ENV_FILE"
  unset TOKEN
  ok "Saved to .sandcastle/.env (chmod 600). It will never be committed."
fi

# --- 3. the seed (self-heal) -----------------------------------------------------------------
step "3/4  Factory seed"
if [ -f "$SEED" ]; then
  ok "Seed present (.sandcastle/sandcastle.mjs). The engine is pulled from the hub on first run."
else
  warn "Seed missing — fetching it from the hub (${HUB_REF})."
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  git -C "$tmp" init -q
  git -C "$tmp" remote add origin "$HUB_REPO"
  git -C "$tmp" fetch -q --depth 1 origin "$HUB_REF" || die "could not fetch $HUB_REF from the hub (check your network)."
  git -C "$tmp" checkout -q FETCH_HEAD
  [ -d "$tmp/sandcastle/seed" ] || die "hub @$HUB_REF has no sandcastle/seed — is the engine released?"
  cp -pR "$tmp/sandcastle/seed/." "$HERE/"
  ok "Installed the seed into .sandcastle/."
fi

# --- 4. launch -------------------------------------------------------------------------------
cat <<EOF

${B}You're set up.${Z} To give the factory work:
  In a GitHub issue, apply the labels  ${B}sf:local${Z}  +  ${B}agent:explore${Z}.
  The poller finds it, explores it in the sandbox, and posts a verdict comment.
  (${B}sf:local${Z} also makes the cloud runner skip it — no double runs.)
EOF

if $SETUP_ONLY; then
  step "Setup complete"
  printf '  Start the factory any time with:  %s./.sandcastle/start.sh%s\n' "$B" "$Z"
  exit 0
fi

step "4/4  Starting the poller — Ctrl-C to stop"
exec node "$SEED" poll "${POLL_ARGS[@]}"
