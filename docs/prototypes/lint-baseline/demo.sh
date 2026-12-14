#!/usr/bin/env bash
set -uo pipefail

CHECK="$(cd "$(dirname "$0")" && pwd)/check_comments.py"
WORK="$(mktemp -d)"
cd "$WORK" || exit 1
git init -q
git config user.name demo
git config user.email demo@localhost
git config commit.gpgsign false
printf "out.txt\n" > .gitignore

SHORT=0
check() { python3 "$CHECK" "$@" > out.txt; rc=$?; if [ "$SHORT" = 1 ]; then sed '/^How to fix/,$d' out.txt; [ -n "$(sed -n '/^How to fix/p' out.txt)" ] && echo "(How to fix: the same block as in scenario 1)"; else cat out.txt; fi; rm -f out.txt; echo "[exit $rc]"; }
commit() { git add -A && git commit -qm "$1"; }
step() { printf '\n## %s\n\n```text\n' "$1"; }
done_step() { printf '```\n'; }

mkdir -p src scripts
cat > src/app.py <<'EOF'
"""App module."""
import os  # noqa: F401


def total(xs):
    # sum the list
    return sum(xs)


def risky():
    # HACK: retry because the API flakes
    return 1
EOF
cat > scripts/run.sh <<'EOF'
#!/usr/bin/env bash
# run the app
python -m src.app
EOF
printf 'def clean():\n    return 0\n' > src/clean.py
commit "seed"

step "0. Adopt: generate the baseline from the current comments"
check
check --init
echo "--- .comment-baseline.json"
cat .comment-baseline.json
commit "adopt"
check
done_step

step "1. A new comment in a file with no comments"
printf 'def clean():\n    # WHY: zero is the neutral value\n    return 0\n' > src/clean.py
git add -A
check
git checkout -q HEAD -- src/clean.py
done_step
SHORT=1

step "2. A new comment in a file that already has comments"
sed -i.bak 's/    return sum(xs)/    # fast path\n    return sum(xs)/' src/app.py && rm src/app.py.bak
git add -A
check
git checkout -q HEAD -- src/app.py
done_step

step "3. A comment is deleted: the hook lowers the baseline and fails once"
sed -i.bak '/# sum the list/d' src/app.py && rm src/app.py.bak
git add -A
check
git add -A
check
commit "drop a tautology"
done_step

step "4. The same deletion in CI, with the baseline left high"
sed -i.bak '/# run the app/d' scripts/run.sh && rm scripts/run.sh.bak
commit "drop comment, skip the hook"
CI=true COMMENT_BASELINE_BASE=HEAD~1 check
check
commit "tighten"
done_step

step "5. A file is renamed"
git mv src/app.py src/core.py
check
git add -A
check
commit "rename"
done_step

step "6. A file with comments is deleted"
git rm -q src/core.py
check
git add -A
check
commit "delete"
done_step

step "7. An agent raises the baseline by hand to make room"
printf 'def clean():\n    # explain\n    return 0\n' > src/clean.py
printf '{\n  "files": {\n    "src/clean.py": 1\n  }\n}\n' > .comment-baseline.json
git add -A
check
done_step

rm -rf "$WORK"
