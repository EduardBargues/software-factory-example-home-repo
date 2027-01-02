from pathlib import Path

from checks.common.check_comments.comment_baseline import (
    base_baseline,
    base_ref,
    baseline_changes,
    raised_entries,
    read_baseline,
    write_baseline,
)
from checks.common.check_comments.comment_diff import added_lines, renames
from checks.common.check_comments.comment_scan import listing, scan
from checks.common.check_comments.directives import EXEMPT_DIRECTIVES

FIX = f"""How to fix: code comments are banned, docstrings included (home repo ADR-0011).
There is no exception for WHY: comments. Decide what each comment is; the first match wins:
  Excuse           -> delete it, and file one `tech-debt` issue per underlying hack
  Decision record  -> move it to the first that fits:
      1. an ADR (hard to reverse, surprising without context, a real trade-off)
      2. the code or a test (a better name, a type, a test that pins the behaviour)
      3. the commit message or PR body
      4. nowhere: delete it
  Stale            -> delete it
  Tautology        -> delete it
Exempt tool directives (their own syntax only; any prose after them counts):
  {", ".join(EXEMPT_DIRECTIVES)}
Never edit the baseline to make room: counts may only go down."""


def check(baseline: Path, in_ci: bool) -> int:
    actual = scan()
    if not baseline.exists():
        print(
            f"comment-check: no {baseline}. Adopt the ban with `/delete-comment adopt`,"
            " which runs this check with --init."
        )
        return 1
    current = read_baseline(baseline.read_text(encoding="utf-8"))  # pragma: no mutate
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
        limit = current.get(path, current.get(moved[path], 0) if path in moved else 0)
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
