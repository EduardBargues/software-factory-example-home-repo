import ast
import io
import json
import os
import subprocess
import sys
import tokenize
from pathlib import Path

BASELINE = ".comment-baseline.json"
EXEMPT = ("noqa", "type: ignore", "nosec", "pragma: no cover", "shellcheck ", "gitleaks:allow", "SPDX-License-Identifier")
HASH_SUFFIXES = {".sh", ".yml", ".yaml", ".toml", ".cfg", ".conf"}
SLASH_SUFFIXES = {".mjs", ".js", ".ts"}

FIX = """How to fix: code comments are banned (ADR "Code comments are banned"), including docstrings.
There is NO exception for WHY: comments. Decide what each comment is (first match wins):
  Excuse     -> delete it, and file one `tech-debt` issue per underlying hack
  Rationale  -> move it to the first that fits:
                  1. an ADR (hard to reverse, surprising without context, a real trade-off)
                  2. the code or a test (a better name, a type, a test that pins the behaviour)
                  3. the commit message or PR body
                  4. nowhere: delete it
  Stale      -> delete it
  Tautology  -> delete it
Tool directives are exempt (noqa, type: ignore, nosec, pragma: no cover, shellcheck, gitleaks:allow, SPDX).
Never edit .comment-baseline.json to make room: counts may only go down."""


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False).stdout


def exempt(text):
    return any(marker in text for marker in EXEMPT)


def python_comments(source):
    found = []
    try:
        for tok in tokenize.generate_tokens(io.StringIO(source).readline):
            if tok.type == tokenize.COMMENT and not (tok.start[0] == 1 and tok.string.startswith("#!")):
                found.append((tok.start[0], tok.string))
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
                body = node.body
                if body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) and isinstance(body[0].value.value, str):
                    found.append((body[0].lineno, '"""' + body[0].value.value.strip().splitlines()[0] + '"""'))
    except (SyntaxError, tokenize.TokenError):
        return []
    return found


def line_comments(source, prefix):
    found = []
    for number, line in enumerate(source.splitlines(), 1):
        stripped = line.strip()
        if number == 1 and stripped.startswith("#!"):
            continue
        if stripped.startswith(prefix):
            found.append((number, stripped))
    return found


def comments_in(path):
    source = Path(path).read_text(encoding="utf-8", errors="replace")
    suffix = Path(path).suffix
    if suffix == ".py":
        found = python_comments(source)
    elif suffix in HASH_SUFFIXES:
        found = line_comments(source, "#")
    elif suffix in SLASH_SUFFIXES:
        found = line_comments(source, "//")
    else:
        return []
    return sorted(c for c in found if not exempt(c[1]))


def scan():
    paths = [p for p in git("ls-files", "-c", "-o", "--exclude-standard").splitlines() if Path(p).is_file()]
    return {p: c for p in paths if (c := comments_in(p))}


def read_baseline(text):
    return json.loads(text).get("files", {}) if text.strip() else {}


def base_ref():
    return os.environ.get("COMMENT_BASELINE_BASE", "HEAD")


def base_baseline():
    shown = subprocess.run(["git", "show", f"{base_ref()}:{BASELINE}"], capture_output=True, text=True, check=False)
    return read_baseline(shown.stdout) if shown.returncode == 0 else None


def renames():
    ref = base_ref()
    diff = git("diff", "--cached", "-M", "--name-status", ref) if ref == "HEAD" else git("diff", "-M", "--name-status", ref)
    moved = {}
    for line in diff.splitlines():
        parts = line.split("\t")
        if parts[0].startswith("R") and len(parts) == 3:
            moved[parts[2]] = parts[1]
    return moved


def added_lines(path):
    ref = base_ref()
    diff = git("diff", "--cached", "-U0", ref, "--", path) if ref == "HEAD" else git("diff", "-U0", ref, "--", path)
    lines = set()
    for line in diff.splitlines():
        if line.startswith("@@"):
            span = line.split("+")[1].split(" ")[0]
            start, _, count = span.partition(",")
            lines.update(range(int(start), int(start) + int(count or 1)))
    return lines


def write_baseline(files):
    Path(BASELINE).write_text(json.dumps({"files": dict(sorted(files.items()))}, indent=2) + "\n", encoding="utf-8")


def main():
    in_ci = bool(os.environ.get("CI"))
    actual = scan()
    if "--init" in sys.argv:
        write_baseline({p: len(c) for p, c in actual.items()})
        print(f"comment-check: wrote {BASELINE} with {sum(len(c) for c in actual.values())} comments in {len(actual)} files.")
        return 0
    if not Path(BASELINE).exists():
        print(f"comment-check: no {BASELINE}. Adopt the ban with `/delete-comment adopt`, which runs this check with --init.")
        return 1
    current = read_baseline(Path(BASELINE).read_text(encoding="utf-8"))
    base = base_baseline()
    moved = renames()

    raised = []
    if base is not None:
        for path, count in current.items():
            allowed = base.get(path, base.get(moved.get(path, ""), 0))
            if count > allowed:
                raised.append(f"  {path}: baseline {count}, but {base_ref()} allows {allowed}")

    new = []
    tight = {}
    for path, found in actual.items():
        limit = current.get(path, current.get(moved.get(path, ""), 0))
        if len(found) > limit:
            fresh = added_lines(path)
            new.append(f"  {path}: {len(found)} comments, baseline allows {limit}")
            new.extend(f"    {'NEW ' if line in fresh else '    '}{path}:{line}  {text}" for line, text in found)
        tight[path] = min(len(found), limit)

    if raised:
        print("comment-check: the baseline was raised. Counts may only go down.\n" + "\n".join(raised) + "\n\n" + FIX)
        return 1
    if new:
        print("comment-check: new code comments.\n" + "\n".join(new) + "\n\n" + FIX)
        return 1
    if tight != current:
        carried = {p: moved[p] for p in tight if p in moved and p not in current and moved[p] in current and moved[p] not in tight}
        changes = [f"  moved {src} -> {dst} ({tight[dst]})" for dst, src in sorted(carried.items())]
        changes += [f"  {p}: {current.get(p, 0)} -> {tight.get(p, 0)}"
                    for p in sorted(set(current) | set(tight))
                    if current.get(p, 0) != tight.get(p, 0) and p not in carried and p not in carried.values()]
        if in_ci:
            print("comment-check: the baseline is not tight. Commit locally so the hook lowers it:\n" + "\n".join(changes))
            return 1
        write_baseline(tight)
        print(f"comment-check: lowered {BASELINE}. Stage it and commit again:\n" + "\n".join(changes))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
