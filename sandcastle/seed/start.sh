#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  -h|--help)
    cat <<'USAGE'
./.sandcastle/start.sh            set up (idempotent) and start the poller
./.sandcastle/start.sh --once     one pass and exit (flags pass through to the engine)
./.sandcastle/start.sh --setup    set up only; don't start the poller
./.sandcastle/start.sh explore N  explore issue N (dry run; --post to comment)

It never commits and never prints your token. Re-run it any time.
USAGE
    exit 0 ;;
esac

HUB_REPO="${FACTORY_HUB_REPO:-https://github.com/EduardBargues/software-factory-example-home-repo.git}"
HUB_REF="${FACTORY_HUB_REF:-v0}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CACHE="${HOME}/.factory/sandcastle/${HUB_REF}"

[ "$(uname -s)" = "Darwin" ] || { echo "error: the local factory needs macOS (Seatbelt sandbox); you're on $(uname -s)." >&2; exit 1; }
command -v git  >/dev/null 2>&1 || { echo "error: git is required. Install it (xcode-select --install) and re-run." >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "error: Node >= 24 is required (https://nodejs.org or 'brew install node'), then re-run." >&2; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)' \
  || { echo "error: Node $(node -v) is too old — the local factory needs Node >= 24 (it runs TypeScript through Node's type stripping). Upgrade and re-run." >&2; exit 1; }

mkdir -p "$CACHE"
if [ ! -d "$CACHE/.git" ]; then
  git -C "$CACHE" init -q
  git -C "$CACHE" remote add origin "$HUB_REPO"
else
  git -C "$CACHE" remote set-url origin "$HUB_REPO"
fi
echo "[seed] pulling engine ${HUB_REPO}@${HUB_REF} -> ${CACHE}" >&2
git -C "$CACHE" fetch -q --depth 1 origin "$HUB_REF" \
  || { echo "error: could not fetch ${HUB_REF} from the hub (check your network, or that the tag exists)." >&2; exit 1; }
git -C "$CACHE" checkout -q -f FETCH_HEAD

ENTRY="$CACHE/sandcastle/onboard.ts"
[ -f "$ENTRY" ] || { echo "error: hub @${HUB_REF} has no sandcastle/onboard.ts — is the engine released at this ref? (if you just merged it, v0 moves once the brakes pass on the hub's main.)" >&2; exit 1; }

exec env \
  SANDCASTLE_TARGET_REPO="$(cd "$HERE/.." && pwd)" \
  SANDCASTLE_CONFIG_DIR="$HERE" \
  node "$ENTRY" "$@"
