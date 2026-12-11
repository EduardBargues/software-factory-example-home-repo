#!/usr/bin/env bash
# new-factory-repo.sh — stand up a new factory child repo, mirroring an existing one.
#
# Automates docs/factory/NEW-REPO-CHECKLIST.md steps 0 (scaffold), 1 (branch
# protection), 2 (labels), 6 (hub wiring hint). The steps that need a human —
# 3 (secrets), 4 (Anthropic WIF), 5 (AWS OIDC) — are PRINTED at the end, not done.
#
# It copies the generic factory machinery verbatim from a reference child
# (default: the Python app) and generates clean per-repo files, including a
# minimal pyproject + a stub src/ and tests/ so the `brakes` check is green from
# the first commit. Assumes the reference (and therefore the new child) is Python.
#
# Usage:
#   scripts/new-factory-repo.sh <name> [--owner O] [--reference R] [--description "..."] [--dry-run]
#
# Example:
#   scripts/new-factory-repo.sh software-factory-example-grill-bot \
#     --description "Slack grilling bot for the software factory."

set -euo pipefail

OWNER="EduardBargues"
REFERENCE="software-factory-example-python"
DESCRIPTION=""
DRY_RUN=false
NAME=""

die() { echo "error: $*" >&2; exit 1; }
usage() { sed -n '3,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage 0 ;;
    --owner) OWNER="$2"; shift 2 ;;
    --reference) REFERENCE="$2"; shift 2 ;;
    --description) DESCRIPTION="$2"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    -*) die "unknown flag: $1" ;;
    *) [ -z "$NAME" ] || die "unexpected argument: $1"; NAME="$1"; shift ;;
  esac
done
[ -n "$NAME" ] || usage 1
[ -z "$DESCRIPTION" ] && DESCRIPTION="A factory child repo ($NAME)."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HUB_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PARENT_DIR="$(cd "$HUB_DIR/.." && pwd)"
REF_DIR="$PARENT_DIR/$REFERENCE"
DEST_DIR="$PARENT_DIR/$NAME"
# Python package name: strip the common prefix, make it an identifier.
PKG="$(printf '%s' "$NAME" | sed 's/^software-factory-example-//; s/[^a-zA-Z0-9]/_/g')"

# --- preconditions ---
command -v gh >/dev/null || die "gh CLI not found"
command -v git >/dev/null || die "git not found"
[ -d "$REF_DIR" ] || die "reference repo not found at $REF_DIR (clone it as a sibling)"
[ ! -e "$DEST_DIR" ] || die "destination already exists: $DEST_DIR"
export GH_TOKEN="${GH_TOKEN:-$(gh auth token 2>/dev/null || true)}"
[ -n "$GH_TOKEN" ] || die "not logged in to gh (run: gh auth login)"
if gh repo view "$OWNER/$NAME" >/dev/null 2>&1; then die "repo $OWNER/$NAME already exists"; fi
HUB_REF="$(git -C "$HUB_DIR" rev-parse HEAD)"

echo "==> New factory repo"
echo "    name:        $OWNER/$NAME"
echo "    reference:   $REFERENCE"
echo "    package:     $PKG"
echo "    hub pin:     $HUB_REF"
echo "    dry-run:     $DRY_RUN"
echo

run() { if $DRY_RUN; then echo "+ $*"; else "$@"; fi; }

# Substitute @@placeholders@@ in a generated file (pipe-delimited so / is safe).
subst() {
  $DRY_RUN && return 0
  sed -e "s|@@NAME@@|$NAME|g" -e "s|@@PKG@@|$PKG|g" -e "s|@@OWNER@@|$OWNER|g" \
      -e "s|@@DESC@@|$DESCRIPTION|g" -e "s|@@HUBREF@@|$HUB_REF|g" "$1" >"$1.tmp" && mv "$1.tmp" "$1"
}

# --- 0. scaffold: copy generic machinery verbatim ---
echo "==> 0. Scaffold (copy generic machinery from $REFERENCE)"
GENERIC=(
  ".github/workflows/auto-label.yml"
  ".github/workflows/morning-rebase.yml"
  ".github/workflows/agent-explore.yml"
  ".github/workflows/agent-implement.yml"
  ".github/workflows/agent-review.yml"
  ".github/workflows/ci.yml"
  ".github/zizmor.yml"
  ".config/pip/pip.conf"
  "scripts/dev-setup.sh"
  "scripts/mint-factory-pat.sh"
  "scripts/check_file_size.py"
  "scripts/check_test_conventions.py"
  "scripts/bump_coverage_baseline.sh"
  ".pre-commit-config.yaml"
  ".editorconfig"
  ".gitattributes"
  ".gitignore"
  "LICENSE"
)
for rel in "${GENERIC[@]}"; do
  [ -f "$REF_DIR/$rel" ] || { echo "  skip (missing in reference): $rel"; continue; }
  echo "  copy  $rel"
  run mkdir -p "$DEST_DIR/$(dirname "$rel")"
  run cp -p "$REF_DIR/$rel" "$DEST_DIR/$rel"
done

# docs/agents/issue-tracker.md — copy and repoint to the new repo.
if [ -f "$REF_DIR/docs/agents/issue-tracker.md" ]; then
  echo "  copy  docs/agents/issue-tracker.md (repointed)"
  run mkdir -p "$DEST_DIR/docs/agents"
  if ! $DRY_RUN; then
    sed "s|$REFERENCE|$NAME|g" "$REF_DIR/docs/agents/issue-tracker.md" >"$DEST_DIR/docs/agents/issue-tracker.md"
  fi
fi

# --- 0a. seed the local sandcastle runner (hub-pulled; home-repo #28) ---
# The child carries only the THIN SEED + per-repo config; the runner engine is pulled from the
# hub at @v0 into ~/.factory/sandcastle/<ref>/ on first use (local analogue of load-shared-skills).
# The seed template is hub-owned, so a seed fix propagates to new repos from one place.
echo "==> 0a. Seed the local sandcastle runner (.sandcastle/ — pulls the engine from the hub)"
if [ -d "$HUB_DIR/sandcastle/seed" ]; then
  run mkdir -p "$DEST_DIR/.sandcastle"
  run cp -pR "$HUB_DIR/sandcastle/seed/." "$DEST_DIR/.sandcastle/"
  echo "  seed  .sandcastle/ (start.sh, .env.example, .gitignore, README.md)  # super-thin seed, ADR-0010"
  echo "        -> a dev runs the local factory with a single command: ./.sandcastle/start.sh"
  echo "  NOTE  .sandcastle/explore.prompt.md is NOT seeded — the prompt is the T4 #52 seam"
  echo "        (hub-owned per-stack prompts); add one until that lands."
else
  echo "  skip (hub seed template missing): sandcastle/seed/"
fi

# --- 0b. generate clean per-repo files ---
echo "==> 0b. Generate per-repo files"
gen() { echo "  gen   $1"; $DRY_RUN && return 0; mkdir -p "$DEST_DIR/$(dirname "$1")"; cat >"$DEST_DIR/$1"; }

gen "skills-lock.json" <<'EOF'
{
  "homeRepo": {
    "repo": "@@OWNER@@/software-factory-example-home-repo",
    "ref": "@@HUBREF@@"
  }
}
EOF
subst "$DEST_DIR/skills-lock.json"

gen ".python-version" <<'EOF'
3.12
EOF

gen "pyproject.toml" <<'EOF'
[project]
name = "@@NAME@@"
version = "0.0.0"
description = "@@DESC@@"
requires-python = ">=3.12"
dependencies = []

[dependency-groups]
dev = [
    "ruff>=0.6",
    "mypy>=1.11",
    "pytest>=8.0",
    "pytest-cov>=5.0",
    "bandit>=1.7",
    "pip-audit>=2.7",
    "pre-commit>=3.8",
    "pytest-mock>=3.0",
    "vulture>=2.11",
    "diff-cover>=11",
]

# Resolve from public PyPI, overriding any token-gated global index. Integrity is
# still enforced by the hash-pinned uv.lock, so this changes the source, not the check.
[[tool.uv.index]]
url = "https://pypi.org/simple"
default = true

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["src/@@PKG@@"]

# --- Brakes configuration ---

[tool.ruff]
line-length = 100
target-version = "py312"
src = ["src", "tests"]

[tool.ruff.lint]
# ANN = annotations must be *present* (mypy strict checks they're sound, not that they
# exist); N = naming; DTZ = timezone-aware datetimes; C90 = complexity gate; LOG =
# logging-call correctness; T20 = no stray print. S is omitted on purpose — bandit
# already runs the same checks standalone, so enabling it here would double-report.
select = ["E", "F", "I", "UP", "B", "SIM", "PL", "RUF", "TID", "ANN", "N", "DTZ", "C90", "LOG", "T20"]

[tool.ruff.lint.mccabe]
max-complexity = 10

[tool.ruff.lint.per-file-ignores]
"scripts/*" = ["T201"]  # scripts are CLIs; print is their output channel
"tests/*" = ["ANN"]     # test functions carry no annotations by convention

[tool.ruff.lint.flake8-tidy-imports.banned-api]
"unittest.mock".msg = "Create mocks with the pytest-mock `mocker` fixture; type hints via pytest_mock.MockType."

[tool.mypy]
python_version = "3.12"
strict = true
files = ["src", "tests", "scripts"]
# Beyond strict (retro: maximal typing): close every avenue `Any` leaks in, and flag
# typos in this config block itself. A repo that wires a decorator framework (whose
# decorators are typed with Any) relaxes these for its entry point with a per-module
# [[tool.mypy.overrides]] — the domain stays strict.
disallow_any_explicit = true
disallow_any_decorated = true
disallow_any_unimported = true
warn_unused_configs = true

# Dead-code check (retro #21): ruff catches unused imports/vars but not unused
# functions/methods. Scans scripts too, so helper usage counts.
[tool.vulture]
paths = ["src", "tests", "scripts"]
min_confidence = 60
# Mock attributes assigned in tests (set, never read) — not real dead code.
ignore_names = ["return_value", "side_effect"]

[tool.pytest.ini_options]
testpaths = ["tests"]
# xml report feeds the diff-cover patch-coverage hook.
addopts = "--cov=@@PKG@@ --cov-report=term-missing --cov-report=xml"

[tool.coverage.run]
# Branch coverage makes the metric stricter, so the ratchet means more.
branch = true
# Omit only the composition root. The entry point wires I/O (clients, threads, env) and
# holds no business logic — the logic it wires is covered by the scenarios. Adapters are
# NEVER omitted: tests mock the external dependency, so the adapters run for real and are
# covered indirectly (CODING_STANDARDS: "mock the dependency, not our own code").
omit = ["src/@@PKG@@/__main__.py"]

[tool.coverage.report]
show_missing = true
precision = 2
# Overall-coverage baseline (the "coverage of main" number), raised UP only by the
# local commit hook (scripts/bump_coverage_baseline.sh) as coverage improves — so only
# a merge updates main. Starts at 0 for a scaffold (a 100% baseline on one line would
# force 100% on the first real code); the ratchet starts once there are >=10 statements,
# capped at the 90% diff-cover patch bar.
fail_under = 0
EOF
subst "$DEST_DIR/pyproject.toml"

gen "src/@@PKG@@/__init__.py" <<'EOF'
"""Scaffold package — replace with the real implementation."""

__version__ = "0.0.0"
EOF
# gen() substitutes nothing; fix the package dir name and placeholders now.
if ! $DRY_RUN; then
  mv "$DEST_DIR/src/@@PKG@@" "$DEST_DIR/src/$PKG"
  subst "$DEST_DIR/src/$PKG/__init__.py"
fi

gen "tests/__init__.py" </dev/null

gen "tests/dsl.py" <<'EOF'
"""Given / When / Then test DSL. A Scenario hides the mocks so tests speak only GLOSSARY terms.

Tense by role: given → future, when → present, then → past. Add domain helpers to the
given / when / then classes as the app grows; keep tests asserting only through `then`.
"""

from pytest_mock import MockerFixture

import @@PKG@@


class Scenario:
    """Holds a test's mocks and state; only the DSL touches them, never a test body."""

    def __init__(self, mocker: MockerFixture) -> None:
        self.mocker = mocker
        self.version = ""


class _Given:
    def the_package(self, scenario: Scenario) -> None:
        """No arrangement needed — the package always exposes its version."""


class _When:
    def its_version_is_read(self, scenario: Scenario) -> None:
        scenario.version = @@PKG@@.__version__


class _Then:
    def the_version_is(self, scenario: Scenario, expected: str) -> None:
        assert scenario.version == expected


given = _Given()
when = _When()
then = _Then()
EOF
subst "$DEST_DIR/tests/dsl.py"

gen "tests/conftest.py" <<'EOF'
import pytest
from pytest_mock import MockerFixture

from tests.dsl import Scenario


@pytest.fixture
def scenario(mocker: MockerFixture) -> Scenario:
    return Scenario(mocker)
EOF

gen "tests/test_version.py" <<'EOF'
from tests.dsl import Scenario, given, then, when


def test_when_reading_the_package_version(scenario: Scenario) -> None:
    given.the_package(scenario)
    when.its_version_is_read(scenario)
    then.the_version_is(scenario, "0.0.0")
EOF

gen "CLAUDE.md" <<'EOF'
# @@NAME@@

@@DESC@@ Part of a multi-repo **software factory** (home-repo ADR-0001).

Read before proposing changes, and use their terms exactly:

- [`GLOSSARY.md`](GLOSSARY.md) — this repo's vocabulary (shared factory terms live in the hub).
- [`CODING_STANDARDS.md`](CODING_STANDARDS.md) — fuzzy rules the review brake enforces.
- [`docs/adr/`](docs/adr/) — Architecture Decision Records.

## The multi-repo factory

- **Hub** — [`software-factory-example-home-repo`](https://github.com/@@OWNER@@/software-factory-example-home-repo) (`../software-factory-example-home-repo`; clone if missing). **Read its `CLAUDE.md` to understand — or answer questions about — the whole factory** (brakes, accelerators, topology). Run *cross-repo* sessions from there.

## Agent skills

### Issue tracker

Issues and specs are tracked in this repo's **GitHub Issues** (via the `gh` CLI). See `docs/agents/issue-tracker.md`.
EOF
subst "$DEST_DIR/CLAUDE.md"

gen "README.md" <<'EOF'
# @@NAME@@

@@DESC@@

Part of a multi-repo software factory — see the hub:
<https://github.com/@@OWNER@@/software-factory-example-home-repo>.

## Local setup

```bash
./scripts/dev-setup.sh
```

## Brakes

Deterministic checks run via pre-commit (every brake at `git commit`) and the `brakes`
CI check:

- `ruff` (+`ANN`/`N`/`DTZ`/`C90`/`LOG`/`T20`), `ruff-format`, `gitleaks`, `bandit`,
  `vulture` (dead code), `actionlint`, `zizmor` (workflow security), `shellcheck`,
  `check-toml`/`check-json`, file-size + test conventions.
- `mypy --strict`, `pytest` (+coverage), `diff-cover` (90% coverage of changed lines),
  `pip-audit`.

**Coverage ratchet:** `fail_under` in `pyproject.toml` is the overall-coverage floor;
the local commit hook raises it when coverage improves (and `pytest` blocks a drop), so
the bump rides the PR and only a merge updates `main`. The ratchet no-ops under `CI=true`,
so CI enforces the floor + patch bar but never edits files.
EOF
subst "$DEST_DIR/README.md"

gen "GLOSSARY.md" <<'EOF'
# Glossary — @@NAME@@

Repo-specific vocabulary. Shared, repo-independent factory vocabulary lives in the
hub's [`GLOSSARY.md`](../software-factory-example-home-repo/GLOSSARY.md) (see the hub's
`GLOSSARY-MAP.md`). Add only terms unique to this repo.
EOF
subst "$DEST_DIR/GLOSSARY.md"

gen "CODING_STANDARDS.md" <<'EOF'
# Coding standards

Conventions the factory enforces — some as automated **checks**, the rest by the **review**
brake (for what no check can express). Grown and pruned via `/retro`.

## Architecture — ports & adapters

- **One technology per adapter.** Technology-specific code (an HTTP client, a cloud SDK, a CLI) lives in its own `src/<pkg>/adapters/<tech>.py` and speaks only that technology. *(Where adapters exist, enforce independence + inward imports with import-linter.)*
- **Adapters are pure functions over primitives** — a client/token + plain values in, plain values out; no injected callables or ports, no held state, no side effect beyond the one vendor call.
- **The domain orchestrates; the entry point wires.** Cross-adapter logic lives in a use-case; the entry point owns the I/O wiring. The domain reaches a vendor only *through* an adapter, never a vendor SDK directly for behaviour. Prefer a maintained library over a CLI subprocess unless the adapter records why.

A structural violation of the above is a **blocking** review finding, not a deferrable nicety.

## Domain modeling

- **Code vocabulary matches [`GLOSSARY.md`](GLOSSARY.md).** One name per concept — no synonyms; coin or rename a term in both places together.
- **Model a real-world link as one cohesive type.** A thing that joins several systems is one dataclass holding all its parts, not a dict keyed by one part with the rest scattered.

## Testing

- **The test DSL speaks the domain** — the `given`/`when`/`then` helpers in [`tests/dsl.py`](tests/dsl.py) read in [`GLOSSARY.md`](GLOSSARY.md) vocabulary, conjugated by role: **given** future, **when** present, **then** past. *(The mechanical rules — `test_when_` naming, given/when/then usage, assert-only-via-`then`, mocks via pytest-mock — are enforced by `scripts/check_test_conventions.py` and ruff.)*
- **Tests are domain scenarios** — assert what the system *does*. Never test an internal helper in isolation, and put conditions that always co-occur under a single `given`.
- **Mock the dependency, not our own code** *(hard factory rule)* — mock only the **external dependencies** our code calls (the SDK, subprocess, HTTP client), **never our own adapter functions**. The adapters then run for real and are covered **indirectly** by the scenarios; there are **no dedicated adapter tests**. Mocking an adapter function hides its bugs and leaves it uncovered. Coverage omits only the composition root (`__main__`), never the adapters.
EOF

run mkdir -p "$DEST_DIR/docs/adr"
$DRY_RUN || : >"$DEST_DIR/docs/adr/.gitkeep"

# --- 0c. lockfile + initial commit + create + push ---
echo "==> 0c. Lockfile, commit, create, push"
if command -v uv >/dev/null; then
  run bash -c "cd '$DEST_DIR' && uv lock"
else
  echo "  warn: uv not found — uv.lock NOT generated; run scripts/dev-setup.sh before the first CI run (brakes uses 'uv sync --locked')."
fi
run bash -c "cd '$DEST_DIR' && git init -q -b main && git add -A && git commit -q -m 'Scaffold factory child repo (new-factory-repo.sh)'"
run gh repo create "$OWNER/$NAME" --public --source="$DEST_DIR" --remote=origin --push --description "$DESCRIPTION"

# --- 1. branch protection ---
echo "==> 1. Branch protection (require 'brakes' strict, PRs, enforce admins, no force-push/delete)"
run gh api -X PUT "repos/$OWNER/$NAME/branches/main/protection" \
  --input - <<'EOF'
{
  "required_status_checks": { "strict": true, "contexts": ["brakes"] },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF

# --- 2. labels (mirror the reference) ---
echo "==> 2. Factory labels (mirrored from $REFERENCE)"
for l in agent:explore agent:implement agent:review agent:rebase; do
  meta="$(gh label list --repo "$OWNER/$REFERENCE" --json name,color,description \
    --jq ".[] | select(.name==\"$l\") | \"\(.color)\t\(.description)\"" 2>/dev/null || true)"
  color="${meta%%$'\t'*}"; desc="${meta#*$'\t'}"
  [ -n "$color" ] || { color="ededed"; desc="factory: $l"; }
  run gh label create "$l" --repo "$OWNER/$NAME" --color "$color" --description "$desc" --force
done
# Local-factory owner + verdict labels (sf:*, verdict:*) — from the one shared definition (#38).
run "$SCRIPT_DIR/provision-local-factory-labels.sh" "$OWNER/$NAME"

# --- 6 + manual steps ---
cat <<EOF

==> DONE (mechanical steps). Remaining — need a human:

  3. Secrets (run the wizard in the new repo):
       cd $DEST_DIR && ./scripts/mint-factory-pat.sh     # FACTORY_PAT (this repo only)
     Set the shared Anthropic WIF secrets (copy from $REFERENCE if reusing the rule):
       ANTHROPIC_FEDERATION_RULE_ID ANTHROPIC_ORGANIZATION_ID ANTHROPIC_SERVICE_ACCOUNT_ID ANTHROPIC_WORKSPACE_ID

  4. Anthropic WIF federation — point a rule at the new repo's immutable OIDC subject:
       gh api repos/$OWNER/$NAME --jq '{owner_id: .owner.id, repo_id: .id}'
     Then broaden an existing rule's subject prefix OR add a dedicated rule
     (subject prefix: repo:$OWNER@<owner_id>/$NAME@<repo_id>) and set ANTHROPIC_FEDERATION_RULE_ID.
     Verify in the Anthropic Console activity log: outcome: success.

  5. AWS OIDC (only if this repo deploys): add its subject to the terraform-<env> role trust.

  6. Wire into the hub — add to $HUB_DIR/CLAUDE.md and GLOSSARY-MAP.md:
       - **$NAME** — $DESCRIPTION Path: \`../$NAME\`. Clone from https://github.com/$OWNER/$NAME.git if missing.

  7. Smoke test — open a trivial issue ("add a line to the README") and confirm it
     auto-chains explore -> implement -> review to a ready PR. Then close it.
EOF
