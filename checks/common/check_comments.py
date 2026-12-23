import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

from checks.common.comment_detection import (
    EXEMPT_DIRECTIVES,
    Comment,
    DetectionError,
    comments_in,
)

FIX = f"""How to fix: code comments are banned, docstrings included (home repo ADR-0011).
There is no exception for WHY: comments. Decide what each comment is; the first match wins:
  Excuse     -> delete it, and file one `tech-debt` issue per underlying hack
  Rationale  -> move it to the first that fits:
                  1. an ADR (hard to reverse, surprising without context, a real trade-off)
                  2. the code or a test (a better name, a type, a test that pins the behaviour)
                  3. the commit message or PR body
                  4. nowhere: delete it
  Stale      -> delete it
  Tautology  -> delete it
Exempt tool directives (their own syntax only; any prose after them counts):
  {", ".join(EXEMPT_DIRECTIVES)}
Never edit the baseline to make room: counts may only go down."""


def git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False)


def tracked_files() -> list[str]:
    listed = git("ls-files", "-z").stdout.split("\0")
    return [path for path in listed if path and Path(path).is_file()]


def scan() -> dict[str, list[Comment]]:
    found: dict[str, list[Comment]] = {}
    for path in tracked_files():
        try:
            comments = comments_in(Path(path))
        except DetectionError as error:
            raise DetectionError(f"{path}: {error}") from error
        if comments:
            found[path] = comments
    return found


def read_baseline(text: str) -> dict[str, int]:
    if not text.strip():
        return {}
    files = json.loads(text).get("files", {})
    counts = {str(path): int(count) for path, count in files.items()}
    return {path: count for path, count in counts.items() if count > 0}


def write_baseline(baseline: Path, counts: dict[str, int]) -> None:
    payload = {"files": dict(sorted(counts.items()))}
    baseline.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def default_branch() -> str | None:
    candidates = []
    if pr_base := os.environ.get("GITHUB_BASE_REF"):
        candidates.append(f"origin/{pr_base}")
    if origin_head := git(
        "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"
    ).stdout.strip():
        candidates.append(origin_head)
    candidates += ["origin/main", "origin/master"]
    for ref in candidates:
        if git("rev-parse", "--verify", "-q", f"{ref}^{{commit}}").returncode == 0:
            return ref
    return None


def base_ref() -> str:
    if override := os.environ.get("COMMENT_BASELINE_BASE"):
        return override
    if branch := default_branch():
        merge_base = git("merge-base", "HEAD", branch)
        if merge_base.returncode == 0 and merge_base.stdout.strip():
            return merge_base.stdout.strip()
    return "HEAD"


def base_baseline(base: str, baseline: Path) -> dict[str, int] | None:
    shown = git("show", f"{base}:./{baseline.as_posix()}")
    return read_baseline(shown.stdout) if shown.returncode == 0 else None


def renames(base: str) -> dict[str, str]:
    fields = git("diff", "--cached", "-M", "--name-status", "-z", base).stdout.split("\0")
    moved: dict[str, str] = {}
    index = 0
    while index < len(fields) and fields[index]:
        status = fields[index]
        if status.startswith(("R", "C")):
            moved[fields[index + 2]] = fields[index + 1]
            index += 3
        else:
            index += 2
    return moved


def added_lines(base: str, path: str) -> set[int]:
    lines: set[int] = set()
    for line in git("diff", "--cached", "-U0", base, "--", path).stdout.splitlines():
        if line.startswith("@@"):
            span = line.split("+", 1)[1].split(" ", 1)[0]
            start, _, count = span.partition(",")
            lines.update(range(int(start), int(start) + int(count or "1")))
    return lines


def raised_entries(
    current: dict[str, int], base: dict[str, int], moved: dict[str, str], base_name: str
) -> list[str]:
    raised = []
    for path, count in sorted(current.items()):
        allowed = base.get(path, base.get(moved.get(path, ""), 0))
        if count > allowed:
            raised.append(f"  {path}: baseline {count}, but {base_name} allows {allowed}")
    return raised


def baseline_changes(
    current: dict[str, int], tight: dict[str, int], moved: dict[str, str]
) -> list[str]:
    carried = {
        new: old
        for new, old in moved.items()
        if new in tight and new not in current and old in current and old not in tight
    }
    changes = [f"  moved {old} -> {new} ({tight[new]})" for new, old in sorted(carried.items())]
    touched = set(carried) | set(carried.values())
    for path in sorted(set(current) | set(tight)):
        if path not in touched and current.get(path, 0) != tight.get(path, 0):
            changes.append(f"  {path}: {current.get(path, 0)} -> {tight.get(path, 0)}")
    return changes


def listing(path: str, found: list[Comment], fresh: set[int]) -> list[str]:
    lines = []
    for comment in found:
        marker = "NEW " if comment.line in fresh else "    "
        lines.append(f"    {marker}{path}:{comment.line}  {comment.text}")
    return lines


def check(baseline: Path, in_ci: bool) -> int:
    actual = scan()
    if not baseline.exists():
        print(
            f"comment-check: no {baseline}. Adopt the ban with `/delete-comment adopt`,"
            " which runs this check with --init."
        )
        return 1
    current = read_baseline(baseline.read_text(encoding="utf-8"))
    base = base_ref()
    moved = renames(base)
    previous = base_baseline(base, baseline)

    raised = raised_entries(current, previous, moved, base) if previous is not None else []
    if raised:
        print(
            "comment-check: the baseline was raised. Counts may only go down.\n"
            + "\n".join(raised)
            + "\n\n"
            + FIX
        )
        return 1

    new: list[str] = []
    tight: dict[str, int] = {}
    for path, found in actual.items():
        limit = current.get(path, current.get(moved.get(path, ""), 0))
        if len(found) > limit:
            fresh = added_lines(base, path)
            new.append(f"  {path}: {len(found)} comments, baseline allows {limit}")
            new.extend(listing(path, found, fresh))
        tight[path] = min(len(found), limit)
    if new:
        print("comment-check: new code comments.\n" + "\n".join(new) + "\n\n" + FIX)
        return 1

    if tight != current:
        changes = baseline_changes(current, tight, moved)
        if in_ci:
            print(
                "comment-check: the baseline is not tight. Commit locally so the hook lowers it:\n"
                + "\n".join(changes)
            )
            return 1
        write_baseline(baseline, tight)
        print(
            f"comment-check: lowered {baseline}. Stage it and commit again:\n" + "\n".join(changes)
        )
        return 1
    return 0


def init(baseline: Path) -> int:
    actual = scan()
    write_baseline(baseline, {path: len(found) for path, found in actual.items()})
    total = sum(len(found) for found in actual.values())
    print(f"comment-check: wrote {baseline} with {total} comments in {len(actual)} files.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="check-comments")
    parser.add_argument("--baseline", type=Path, default=Path(".comment-baseline.json"))
    parser.add_argument("--init", action="store_true")
    args = parser.parse_args(argv)
    try:
        if args.init:
            return init(args.baseline)
        return check(
            args.baseline,
            in_ci=os.environ.get("CI", "").lower() not in ("", "0", "false"),
        )
    except DetectionError as error:
        print(f"comment-check: cannot read {error}. Fix the file so it parses.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
