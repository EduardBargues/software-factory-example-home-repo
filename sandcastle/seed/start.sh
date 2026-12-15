#!/usr/bin/env bash
# start.sh — the local-factory SEED. The ONE irreducible file a child repo carries (home-repo #36;
# ADR-0010). It does only what cannot be done from inside the engine — the bash preflight (you
# can't check "is Node installed?" from a Node script) — then pulls the hub engine at the moving
# tag @v0 into the per-ref cache and hands off to its entrypoint. ALL evolving logic (onboarding,
# credential, gh auth, dispatch) lives in the pulled engine and auto-updates at @v0; keep this
# file tiny and stable.
#
#   ./.sandcastle/start.sh            # set up (idempotent) and start the poller
#   ./.sandcastle/start.sh --once     # one pass and exit     (flags pass through to the engine)
#   ./.sandcastle/start.sh --setup    # set up only; don't start the poller
#   ./.sandcastle/start.sh explore N  # explore issue N       (dry run; --post to comment)
#
# It never commits and never prints your token. Re-run it any time.
set -euo pipefail

# Offline help: answer -h/--help from this file's own header, with NO network pull (the engine's
# own --help needs the pull; this keeps the one-liner usable before anything is fetched). Printing
# the header — not a second copy — keeps help drift-free.
case "${1:-}" in
  -h|--help) sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
esac

# Hub location + ref (overridable only for testing a ref before it is released to @v0).
HUB_REPO="${FACTORY_HUB_REPO:-https://github.com/EduardBargues/software-factory-example-home-repo.git}"
HUB_REF="${FACTORY_HUB_REF:-v0}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"  # this repo's .sandcastle/
CACHE="${HOME}/.factory/sandcastle/${HUB_REF}"        # shared per-ref cache (local load-shared-skills)

# --- irreducible preflight (the only thing that MUST stay in bash) ---------------------------
# The runner sandboxes the agent with macOS Seatbelt, so it runs on macOS only.
[ "$(uname -s)" = "Darwin" ] || { echo "error: the local factory needs macOS (Seatbelt sandbox); you're on $(uname -s)." >&2; exit 1; }
command -v git  >/dev/null 2>&1 || { echo "error: git is required. Install it (xcode-select --install) and re-run." >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "error: Node >= 24 is required (https://nodejs.org or 'brew install node'), then re-run." >&2; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)' \
  || { echo "error: Node $(node -v) is too old — the local factory needs Node >= 24 (it runs TypeScript through Node's type stripping). Upgrade and re-run." >&2; exit 1; }

# --- pull the engine at @v0 into the per-ref cache (folds in the old sandcastle.mjs pull logic) -
# Mirrors load-shared-skills: init + fetch the exact ref + checkout FETCH_HEAD. A moving tag is
# re-fetched each run so the child auto-latests; node_modules (untracked) survives the checkout.
mkdir -p "$CACHE"
if [ ! -d "$CACHE/.git" ]; then
  git -C "$CACHE" init -q
  git -C "$CACHE" remote add origin "$HUB_REPO"
fi
echo "[seed] pulling engine ${HUB_REPO}@${HUB_REF} -> ${CACHE}" >&2
git -C "$CACHE" fetch -q --depth 1 origin "$HUB_REF" \
  || { echo "error: could not fetch ${HUB_REF} from the hub (check your network, or that the tag exists)." >&2; exit 1; }
git -C "$CACHE" checkout -q -f FETCH_HEAD

ENTRY="$CACHE/sandcastle/onboard.ts"
[ -f "$ENTRY" ] || { echo "error: hub @${HUB_REF} has no sandcastle/onboard.ts — is the engine released at this ref? (if you just merged it, move v0.)" >&2; exit 1; }

# --- hand off to the pulled entrypoint: onboarding + dispatch. Pass the target repo + config dir
#     so the repo-agnostic engine knows what to act on and where the per-dev .env lives. ---------
exec env \
  SANDCASTLE_TARGET_REPO="$(cd "$HERE/.." && pwd)" \
  SANDCASTLE_CONFIG_DIR="$HERE" \
  node "$ENTRY" "$@"
