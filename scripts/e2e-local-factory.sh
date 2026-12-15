#!/usr/bin/env bash
# shellcheck disable=SC2329

set -euo pipefail

if [[ -t 1 ]] && command -v tput >/dev/null 2>&1 && [[ "$(tput colors 2>/dev/null || echo 0)" -ge 8 ]]; then
  BOLD=$(tput bold); DIM=$(tput dim); RESET=$(tput sgr0)
  BLUE=$(tput setaf 4); GREEN=$(tput setaf 2); YELLOW=$(tput setaf 3)
else
  BOLD=""; DIM=""; RESET=""; BLUE=""; GREEN=""; YELLOW=""
fi

TOTAL_STAGES=0

_STAGE_INDEX=0
ENV_FILE="${ENV_FILE:-.env}"
WRITTEN_ENV=()
WRITTEN_SECRET=()
SKIPPED=()

_clear() {
  [[ -t 1 ]] || return 0
  if command -v tput >/dev/null 2>&1 && tput clear 2>/dev/null; then return 0; fi
  printf '\033[2J\033[3J\033[H'
}

banner() {
  _clear
  printf '\n%s%s  %s%s\n' "$BOLD" "$BLUE" "$1" "$RESET"
  printf '%s  %s stages%s\n\n' "$DIM" "$TOTAL_STAGES" "$RESET"
  printf '%s  You drive the browser; this wizard tells you exactly what to do and\n' "$DIM"
  printf '  captures the values you copy back. Stop any time with Ctrl-C and re-run\n'
  printf '  later, since it remembers values already saved.%s\n' "$RESET"
  pause "Ready to start?"
}

stage() {
  _clear
  _STAGE_INDEX=$((_STAGE_INDEX + 1))
  printf '\n%s%s▸ Stage %s/%s · %s%s\n' \
    "$BOLD" "$BLUE" "$_STAGE_INDEX" "$TOTAL_STAGES" "$1" "$RESET"
}

say()  { printf '  %s\n' "$1"; }
step() { printf '  %s•%s %s\n' "$BLUE" "$RESET" "$1"; }
note() { printf '  %s%s%s\n' "$DIM" "$1" "$RESET"; }
warn() { printf '  %s⚠ %s%s\n' "$YELLOW" "$1" "$RESET"; }

open_url() {
  local url="$1"
  printf '  %s↗ opening%s %s\n' "$GREEN" "$RESET" "$url"
  { if   command -v wslview     >/dev/null 2>&1; then wslview "$url"
    elif command -v explorer.exe >/dev/null 2>&1; then explorer.exe "$url"
    elif command -v xdg-open    >/dev/null 2>&1; then xdg-open "$url"
    elif command -v open        >/dev/null 2>&1; then open "$url"
    else false; fi
  } >/dev/null 2>&1 || warn "couldn't open a browser, so visit it manually: $url"
}

pause() {
  printf '  %s%s%s ' "$DIM" "${1:-Press Enter to continue}" "$RESET"
  read -r _ || true
}

confirm() {
  local reply=""
  printf '  %s? %s [y/N] ' "$YELLOW" "$1"
  read -r reply || true
  [[ "$reply" =~ ^[Yy] ]]
}

_existing() {
  [[ -f "$ENV_FILE" ]] || return 1
  local line value sq="'\\''"; line=$(grep -E "^${1}=" "$ENV_FILE" | tail -n1) || return 1
  value="${line#*=}"
  if [[ "$value" == \'*\' ]]; then value="${value:1:${#value}-2}"; value="${value//"$sq"/\'}"
  elif [[ "$value" == \"*\" ]]; then
    value="${value:1:${#value}-2}"
    [[ "$value" == *[\\\$\"]* ]] && return 1
  fi
  printf '%s' "$value"
}

ask() {
  local key="$1" prompt="$2" current input rl_ignore_start=$'\001' rl_ignore_end=$'\002' p rc=0
  current=$(_existing "$key" || true)
  p="  $rl_ignore_start$BOLD$rl_ignore_end$prompt$rl_ignore_start$RESET$rl_ignore_end "
  [[ -n "$current" ]] && p+="$rl_ignore_start$DIM${rl_ignore_end}[Enter keeps current]$rl_ignore_start$RESET$rl_ignore_end "
  read -e -r -p "$p" input || rc=1
  if (( rc )) && [[ -z "$input" ]]; then return 1; fi
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

ask_secret() {
  local key="$1" prompt="$2" current input rc=0
  current=$(_existing "$key" || true)
  if [[ -n "$current" ]]; then
    printf '  %s%s%s %s[Enter keeps current]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -rs input || rc=1
  printf '\n'
  if (( rc )) && [[ -z "$input" ]]; then return 1; fi
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

write_env() {
  local key="$1" value="$2" tmp sq="'\\''"
  [[ -e "$ENV_FILE" ]] || (umask 077 && : > "$ENV_FILE")
  tmp=$(mktemp)
  grep -vE "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf "%s='%s'\n" "$key" "${value//\'/$sq}" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  printf -v "$key" '%s' "$value"
  WRITTEN_ENV+=("$key")
  printf '  %s✓ wrote%s %s → %s\n' "$GREEN" "$RESET" "$key" "$ENV_FILE"
}

set_secret() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if printf '%s' "$value" | gh secret set "$name" >/dev/null 2>&1; then
      WRITTEN_SECRET+=("$name")
      printf '  %s✓ set%s GitHub secret %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub secret $name (set it manually: gh secret set $name)")
  warn "skipped GitHub secret $name: gh not ready; set it later"
}

set_var() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if gh variable set "$name" --body "$value" >/dev/null 2>&1; then
      printf '  %s✓ set%s GitHub variable %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub variable $name")
  warn "skipped GitHub variable $name, gh not ready; set it later"
}

finish() {
  _clear
  printf '\n%s%s  ✓ Setup complete%s\n' "$BOLD" "$GREEN" "$RESET"
  (( ${#WRITTEN_ENV[@]} ))    && note "wrote ${#WRITTEN_ENV[@]} value(s) to $ENV_FILE: ${WRITTEN_ENV[*]}"
  (( ${#WRITTEN_SECRET[@]} )) && note "set ${#WRITTEN_SECRET[@]} GitHub secret(s): ${WRITTEN_SECRET[*]}"
  if (( ${#SKIPPED[@]} )); then
    printf '\n'; warn "still to do by hand:"
    for s in "${SKIPPED[@]}"; do note "  - $s"; done
  fi
  printf '\n'
}

run_wizard() {

TOTAL_STAGES=10

REPO=""
ISSUE="" YES=false
usage() {
  cat <<'EOF'
Usage:
  scripts/e2e-local-factory.sh <workdir> [--yes]

  <workdir>  REQUIRED absolute path where the e2e runs (created if missing). The QA clone goes
             in <workdir>/<name>-<timestamp>/ — the ONLY local thing this script ever deletes.
  --yes      don't prompt at the gate or for cleanup (cleanup = close the PR, delete the ticket + clone)

  The repo is the ticket's: each scripts/e2e-tickets/<name>.md (line 1 "# Title", then the body)
  is the QA ticket for the child repo <hub-owner>/<name>. One template → used; several → you pick.
  Every run starts from scratch: a NEW unlabelled "[e2e] …" ticket and a NEW clone; the engine is
  force-pulled at v0 by the seed and checked against the hub's live v0. Cleanup touches ONLY what this
  run created: closes its PR (unmerged, branch deleted), deletes its ticket, deletes its clone.
EOF
  exit "${1:-0}"
}
WORKDIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage 0 ;;
    --yes) YES=true; shift ;;
    -*) printf 'unknown argument: %s (see --help)\n' "$1" >&2; exit 2 ;;
    *) [ -z "$WORKDIR" ] || { printf 'only one <workdir> allowed\n' >&2; exit 2; }; WORKDIR="$1"; shift ;;
  esac
done
[ -n "$WORKDIR" ] || { printf '<workdir> is required\n\n' >&2; usage 1; }
[[ "$WORKDIR" == /* ]] || { printf '<workdir> must be an absolute path\n' >&2; exit 2; }
WORKDIR="${WORKDIR%/}"
case "$WORKDIR" in ""|"$HOME"|/Users|/tmp|/private/tmp) printf 'refusing <workdir> %s — use a dedicated folder\n' "${WORKDIR:-/}" >&2; exit 2 ;; esac
ENGINE_CACHE="$HOME/.factory/sandcastle"
HUB_GIT="https://github.com/EduardBargues/software-factory-example-home-repo.git"
HUB_OWNER="$(printf '%s' "$HUB_GIT" | sed -E 's#^https://github.com/([^/]+)/.*#\1#')"
TICKETS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/e2e-tickets"
templates=()
for f in "$TICKETS_DIR"/*.md; do [ -f "$f" ] && templates+=("$f"); done
(( ${#templates[@]} )) || { printf 'no QA ticket templates in %s\n' "$TICKETS_DIR" >&2; exit 2; }
if (( ${#templates[@]} == 1 )); then
  TICKET_FILE="${templates[0]}"
else
  printf 'Which child repo to QA?\n'
  PS3="number> "
  select f in "${templates[@]##*/}"; do [ -n "$f" ] && { TICKET_FILE="$TICKETS_DIR/$f"; break; }; done
  [ -n "${TICKET_FILE:-}" ] || exit 2
fi
REPO="$HUB_OWNER/$(basename "$TICKET_FILE" .md)"
[[ "$REPO" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || { printf 'bad template name: %s\n' "$TICKET_FILE" >&2; exit 2; }
QA_DIR="$WORKDIR/${REPO#*/}-$(date +%Y%m%d-%H%M%S)"
CREATED_ISSUE=""
CREATED_PR=""
CREATED_CLONE=false
E2E_PREFIX="[e2e] "
BRANCH=""
RUN_EXPLORE_FOOTER="local sandcastle explore runner"
IDLE="0 PRs to review · 0 to implement · 0 to explore"
LOOP_PID="" TAIL_PID="" LOG="" PR="" VERDICT_LABEL=""

fail() {
  printf '\n  %s%s✗ FAIL:%s %s\n' "$BOLD" "$YELLOW" "$RESET" "$*" >&2
  [ -z "$CREATED_ISSUE" ] || printf '  %s(this run created #%s — rerun, or delete it on GitHub)%s\n' "$DIM" "$CREATED_ISSUE" "$RESET" >&2
  [ -f "${QA_DIR:-}/.sandcastle/.env" ] && printf '  %s(the QA clone %s holds your token in .sandcastle/.env — delete it when done: rm -rf "%s")%s\n' "$DIM" "$QA_DIR" "$QA_DIR" "$RESET" >&2
  printf '\n' >&2; exit 1
}
ok()   { printf '  %s✓%s %s\n' "$GREEN" "$RESET" "$*"; }
doing() { printf '  %s… %s%s\n' "$DIM" "$*" "$RESET"; }
ls_remote() { GIT_TERMINAL_PROMPT=0 GIT_HTTP_LOW_SPEED_LIMIT=1 GIT_HTTP_LOW_SPEED_TIME=20 git ls-remote "$@" | cut -f1; }
remove_clone() {
  $CREATED_CLONE || fail "refusing to delete $QA_DIR: this run did not create it"
  [ "$(dirname "$QA_DIR")" = "$WORKDIR" ] && [ "$QA_DIR" != "$WORKDIR" ] || fail "refusing to delete $QA_DIR: not inside $WORKDIR"
  rm -rf -- "$QA_DIR"
}
gate() { $YES && return 0; confirm "$1"; }
labels_of() { gh issue view "$ISSUE" -R "$REPO" --json labels -q '[.labels[].name]|join(",")'; }
open_pr() { gh pr list -R "$REPO" --head "$BRANCH" --state open --json number -q '.[0].number // empty'; }
kill_tree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$c"; done; kill "$1" 2>/dev/null || true; }
stop_loop() { [ -z "$LOOP_PID" ] || kill_tree "$LOOP_PID"; [ -z "$TAIL_PID" ] || kill_tree "$TAIL_PID"; LOOP_PID="" TAIL_PID=""; }
trap stop_loop EXIT INT TERM
wait_until() {
  local desc="$1" timeout="$2" start=$SECONDS; shift 2
  local last_report=$SECONDS el
  doing "waiting for: $desc (checks every 10s, gives up after $((timeout / 60)) min)"
  until "$@"; do
    kill -0 "$LOOP_PID" 2>/dev/null || fail "the loop exited while waiting for: $desc (log: $LOG)"
    (( SECONDS - start < timeout )) || fail "timed out waiting for: $desc (log: $LOG)"
    if (( SECONDS - last_report >= 60 )); then
      el=$(( SECONDS - start ))
      doing "still waiting for $desc — $((el / 60))m$((el % 60))s elapsed; loop alive"
      last_report=$SECONDS
    fi
    sleep 10
  done
}
log_has() { grep -qF -- "$1" "$LOG"; }

banner "Local factory end-to-end QA on $REPO"

stage "Preflight"
[ "$(uname -s)" = Darwin ] || fail "macOS only (Seatbelt sandbox)"
doing "checking tools (gh, git, node) and your gh login"
for t in gh git node; do command -v "$t" >/dev/null || fail "$t not found"; done
gh auth status >/dev/null 2>&1 || fail "gh is not logged in — run: gh auth login"
ok "gh logged in as $(gh api user -q .login) (your own auth)"
doing "checking no other local factory loop is running"
if pgrep -f "^node .*/poll\.ts" >/dev/null; then fail "a local factory loop is already running — stop it first (one loop per repo)"; fi
ok "no other loop running"
TITLE="$E2E_PREFIX$(head -1 "$TICKET_FILE" | sed 's/^#[[:space:]]*//')"
[ "$TITLE" != "$E2E_PREFIX" ] || fail "$TICKET_FILE has no '# Title' on line 1"
doing "checking $REPO is reachable with your gh login"
gh repo view "$REPO" --json name >/dev/null 2>&1 || fail "$REPO not found or not accessible with your gh login"
ok "QA ticket template: $TICKET_FILE"

doing "checking the local factory queue on $REPO is empty"
queued="$(gh issue list -R "$REPO" --state open --label sf:local --json number,labels \
  -q '[.[] | select([.labels[].name] | any(. == "agent:explore" or . == "agent:implement")) | "#\(.number)"] | join(" ")')"
queued_prs="$(gh pr list -R "$REPO" --state open --label sf:local --label agent:review --json number,isDraft \
  -q '[.[] | select(.isDraft) | "PR #\(.number)"] | join(" ")')"
[ -z "$queued$queued_prs" ] || fail "the local queue isn't empty ($queued $queued_prs) — the loop would work those too; clear them first"
ok "local factory queue is empty"

doing "creating a new QA ticket on $REPO from $(basename "$TICKET_FILE")"
url="$(tail -n +2 "$TICKET_FILE" | gh issue create -R "$REPO" --title "$TITLE" --body-file -)" || fail "could not create the QA ticket"
ISSUE="${url##*/}"
[[ "$ISSUE" =~ ^[0-9]+$ ]] || fail "unexpected gh issue create output: $url"
CREATED_ISSUE="$ISSUE"
BRANCH="sandcastle-implement/issue-$ISSUE"
[ "$(gh issue view "$ISSUE" -R "$REPO" --json state -q .state)" = OPEN ] || fail "#$ISSUE is not open"
[ -z "$(labels_of)" ] || fail "#$ISSUE was created with labels ($(labels_of))"
[ -z "$(open_pr)" ] || fail "an open $BRANCH PR already exists"
doing "checking #$ISSUE has no labels, PR or branch yet"
[ -z "$(ls_remote --heads "https://github.com/$REPO.git" "$BRANCH")" ] || fail "branch $BRANCH already exists"
ok "created #$ISSUE \"$TITLE\" — open, no labels, no PR, no branch"
note "$url"
pause

stage "Fresh start: new clone"
[ ! -e "$QA_DIR" ] || fail "$QA_DIR already exists — refusing to reuse it"
mkdir -p "$WORKDIR"
doing "cloning $REPO into $QA_DIR"
git clone -q "https://github.com/$REPO.git" "$QA_DIR"
CREATED_CLONE=true
ok "cloned $REPO @ $(git -C "$QA_DIR" rev-parse --short HEAD) into a NEW directory: $QA_DIR"
note "engine: the seed force-pulls v0 into $ENGINE_CACHE on start (checked against the live v0 in stage 4)"
[ -z "$(git -C "$QA_DIR" status --porcelain)" ] || fail "the fresh clone is not clean"
[ ! -e "$QA_DIR/.sandcastle/.env" ] || fail "the fresh clone already has a .sandcastle/.env"
[ -x "$QA_DIR/.sandcastle/start.sh" ] || fail "$REPO has no .sandcastle/start.sh seed on its default branch"
ok "clone is clean, has the seed, and holds no credential yet"
pause

stage "Sandbox credential"
ENV_FILE="$QA_DIR/.sandcastle/.env"
git -C "$QA_DIR" check-ignore -q .sandcastle/.env || fail ".sandcastle/.env is NOT gitignored in the QA clone — refusing to write a secret there"
say "The Seatbelt sandbox can't read your macOS Keychain, so the runners need their own token."
say "It goes ONLY into the QA clone's gitignored .sandcastle/.env (mode 0600) and is never shown."
note "Nothing else is needed: the repo-root .env (Slack bot secrets) isn't used by the factory."
if confirm "Use an Anthropic API key (API billing) instead of a subscription token?"; then
  ask_secret ANTHROPIC_API_KEY "Paste your ANTHROPIC_API_KEY (input hidden):"
  [ -n "$ANTHROPIC_API_KEY" ] || fail "no key entered"
  write_env ANTHROPIC_API_KEY "$ANTHROPIC_API_KEY"
else
  if [ -z "$(_existing CLAUDE_CODE_OAUTH_TOKEN || true)" ] && command -v claude >/dev/null 2>&1 \
      && confirm "Mint a new subscription token now with 'claude setup-token'?"; then
    step "Follow the browser prompt; the command then prints a token — copy it."
    claude setup-token || warn "claude setup-token did not finish cleanly — paste a token if you have one"
  fi
  ask_secret CLAUDE_CODE_OAUTH_TOKEN "Paste your CLAUDE_CODE_OAUTH_TOKEN (input hidden):"
  [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ] || fail "no token entered"
  write_env CLAUDE_CODE_OAUTH_TOKEN "$CLAUDE_CODE_OAUTH_TOKEN"
fi
chmod 600 "$ENV_FILE"
ok "$ENV_FILE is mode $(stat -f %Lp "$ENV_FILE") and gitignored"
pause

stage "Start the loop"
doing "starting the loop: ./.sandcastle/start.sh --repo $REPO (the seed pulls the engine at v0, then npm ci on first run)"
START_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
mkdir -p "$QA_DIR/.sandcastle/logs"
LOG="$QA_DIR/.sandcastle/logs/e2e-$ISSUE-$(date +%Y%m%d-%H%M%S).log"
( cd "$QA_DIR" && exec ./.sandcastle/start.sh --repo "$REPO" ) >"$LOG" 2>&1 </dev/null &
LOOP_PID=$!
( tail -n +1 -f "$LOG" 2>/dev/null | grep --line-buffered -E '^\[poll |^\[(explore|implement|review)\] |^VERDICT:' \
  | awk '{ print "    │ " $0; fflush() }' ) &
TAIL_PID=$!
note "log: $LOG"
wait_until "the loop's first heartbeat" 300 log_has "PRs to review"
doing "checking the pulled engine matches the hub's live v0"
pulled="$(git -C "$ENGINE_CACHE/v0" rev-parse HEAD 2>/dev/null || true)"
live="$(ls_remote "$HUB_GIT" 'refs/tags/v0^{}')"; [ -n "$live" ] || live="$(ls_remote "$HUB_GIT" refs/tags/v0)"
[ -n "$pulled" ] && [ "$pulled" = "$live" ] || fail "engine cache (${pulled:-missing}) does not match the hub's live v0 (${live:-?})"
ok "loop is polling $REPO; engine pulled at the live v0 (${pulled:0:7})"
sleep 2

stage "Explore"
say "Applying the entry labels as the human would — owner first, so the cloud gate sees sf:local."
doing "adding sf:local, then agent:explore, to #$ISSUE"
gh issue edit "$ISSUE" -R "$REPO" --add-label sf:local >/dev/null
gh issue edit "$ISSUE" -R "$REPO" --add-label agent:explore >/dev/null
ok "#$ISSUE labels: [$(labels_of)]"
doing "the loop will now pick up #$ISSUE for explore (a sandboxed agent reads the ticket and the code; typically a few minutes)"
has_verdict() { labels_of | grep -q 'verdict:'; }
wait_until "the explore verdict label on #$ISSUE" 1200 has_verdict
VERDICT_LABEL="$(labels_of | tr ',' '\n' | grep '^verdict:')"
ok "explore finished → $VERDICT_LABEL"
labels_of | grep -q 'agent:implement' && fail "agent:implement was auto-applied (authority boundary broken)"
ok "agent:implement NOT auto-applied"
doing "fetching the explore comment and checking it is only the report"
BODY="$(gh api "repos/$REPO/issues/$ISSUE/comments" --paginate \
  -q "[.[] | select(.body | contains(\"$RUN_EXPLORE_FOOTER\"))] | last | .body")"
[ -n "$BODY" ] && [ "$BODY" != null ] || fail "no local explore comment on #$ISSUE"
first="$(printf '%s\n' "$BODY" | sed '/^[[:space:]]*$/d' | head -1)"
request_heading='^[[:space:]]*(#{1,6}[[:space:]]*)?([0-9]+\.[[:space:]]*)?(\*\*)?Request'
[[ "$first" =~ $request_heading ]] \
  || fail "explore comment does not START at the Request heading (leaked narration?): ${first:0:120}"
printf '%s\n' "$BODY" | grep -qE '^VERDICT: (easy-call|needs-a-human|blocked)' || fail "explore comment has no VERDICT line"
nverdicts="$(printf '%s\n' "$BODY" | grep -o 'VERDICT:' | wc -l | tr -d ' ')"
[ "$nverdicts" = 1 ] || fail "explore comment has $nverdicts VERDICTs — text after the verdict leaked into it"
for leak in "$HOME" "/Users/" "function_results" ".sandcastle/worktrees"; do
  printf '%s' "$BODY" | grep -qF -- "$leak" && fail "explore comment leaks '$leak'"
done
ok "comment is only the report ($(printf '%s' "$BODY" | wc -c | tr -d ' ') chars; no local paths or transcript)"
pause

stage "Human gate: approve implementation"
printf '%s\n' "$BODY" | sed 's/^/    /'
printf '\n'
[ "$VERDICT_LABEL" = "verdict:easy-call" ] || warn "verdict is $VERDICT_LABEL, not easy-call"
if gate "Apply agent:implement to #$ISSUE (the human entry gate)?"; then
  doing "adding agent:implement to #$ISSUE"
  gh issue edit "$ISSUE" -R "$REPO" --add-label agent:implement >/dev/null
  ok "agent:implement applied"
else
  stop_loop; say "Stopped at the gate — explore verified. Loop stopped."; exit 0
fi

stage "Implement"
doing "the loop will now implement #$ISSUE in a sandbox: branch, code, tests, draft PR (typically 10–30 min)"
pr_exists() { [ -n "$(open_pr)" ]; }
wait_until "an open PR on $BRANCH" 2400 pr_exists
PR="$(open_pr)"
CREATED_PR="$PR"
doing "checking PR #$PR's labels"
pr_labels="$(gh pr view "$PR" -R "$REPO" --json labels -q '[.labels[].name]|join(",")')"
[[ ",$pr_labels," == *",sf:local,"* && ",$pr_labels," == *",agent:review,"* ]] \
  || fail "PR #$PR lacks sf:local + agent:review (has: $pr_labels)"
ok "PR #$PR opened on $BRANCH with [$pr_labels]"
sleep 2

stage "Review"
doing "the loop will now review PR #$PR in a sandbox, then mark it ready (typically 5–20 min)"
pr_ready() { [ "$(gh pr view "$PR" -R "$REPO" --json isDraft -q .isDraft)" = false ]; }
wait_until "PR #$PR marked ready" 2400 pr_ready
[ "$(gh pr view "$PR" -R "$REPO" --json state -q .state)" = OPEN ] || fail "PR #$PR is not OPEN (auto-merged?)"
doing "checking PR #$PR is open, not merged, and has a review comment"
ncom="$(gh pr view "$PR" -R "$REPO" --json comments -q '.comments|length')"
[ "$ncom" -ge 1 ] || fail "no review comment on PR #$PR"
ok "PR #$PR is ready, has $ncom comment(s), NOT merged"
sleep 2

stage "Idle, pickup order, cloud coexistence"
idle_after_review() { awk -v r="review PR #$PR" -v i="$IDLE" 'index($0,r){s=1} s&&index($0,i){f=1} END{exit !f}' "$LOG"; }
wait_until "an idle heartbeat after the review" 300 idle_after_review
doing "checking the pickup order in the loop log"
order="$(grep -oE "\] (explore issue|implement issue|review PR) #[0-9]+" "$LOG" | sed 's/^\] //' | tr '\n' '|')"
[ "$order" = "explore issue #$ISSUE|implement issue #$ISSUE|review PR #$PR|" ] || fail "unexpected pickup order: $order"
ok "pickups in order: explore #$ISSUE → implement #$ISSUE → review PR #$PR, then idle"
doing "checking every cloud agent run since start was skipped (sf:local coexistence)"
bad="$(gh run list -R "$REPO" --limit 50 --json workflowName,conclusion,status,createdAt \
  -q "[.[] | select(.createdAt >= \"$START_ISO\") | select(.workflowName | test(\"^agent-(explore|implement|review)\$\"))
       | select(.conclusion != \"skipped\")] | map(\"\(.workflowName)=\(.conclusion // .status)\") | join(\", \")")"
[ -z "$bad" ] || fail "cloud agent runs did not skip: $bad"
ok "every cloud agent-explore/implement/review run since start was skipped"
doing "stopping the loop"
stop_loop
ok "loop stopped"
printf '\n  %s%sPASS%s — #%s: no labels → explore (%s) → implement (PR #%s) → review (ready) → idle\n' \
  "$BOLD" "$GREEN" "$RESET" "$ISSUE" "$VERDICT_LABEL" "$PR"
note "log: $LOG"
note "PR:  https://github.com/$REPO/pull/$PR"
pause

stage "Cleanup — only what this run created"
if [ -n "$CREATED_PR" ] && { $YES || confirm "Close PR #$CREATED_PR (opened by this run) unmerged and delete its branch?"; }; then
  doing "closing PR #$CREATED_PR and deleting $BRANCH"
  head="$(gh pr view "$CREATED_PR" -R "$REPO" --json headRefName,state -q '"\(.headRefName) \(.state)"')"
  [ "$head" = "$BRANCH OPEN" ] || fail "refusing to close PR #$CREATED_PR: expected an open PR on $BRANCH, got '$head'"
  gh pr close "$CREATED_PR" -R "$REPO" --delete-branch >/dev/null && ok "closed PR #$CREATED_PR unmerged (branch $BRANCH deleted)"
else
  say "Kept PR #$PR: https://github.com/$REPO/pull/$PR"
fi
if [ -n "$CREATED_ISSUE" ] && { $YES || confirm "Delete ticket #$CREATED_ISSUE (created by this run) from GitHub? This can't be undone."; }; then
  doing "deleting ticket #$CREATED_ISSUE"
  gh issue delete "$CREATED_ISSUE" -R "$REPO" --yes >/dev/null && ok "deleted ticket #$CREATED_ISSUE"
else
  say "Kept ticket #$ISSUE."
fi
if $YES || confirm "Delete the QA clone $QA_DIR (it holds your token in .sandcastle/.env)?"; then
  doing "deleting $QA_DIR"
  remove_clone && ok "deleted $QA_DIR (and the token file in it)"
  LOG="(deleted with the QA clone)"
else
  warn "kept $QA_DIR — it holds your token in .sandcastle/.env; delete it when done"
fi

finish
printf '  %s%sE2E PASS%s — #%s → PR #%s (log: %s)\n\n' "$BOLD" "$GREEN" "$RESET" "$ISSUE" "$PR" "$LOG"
}

run_wizard "$@"; exit
