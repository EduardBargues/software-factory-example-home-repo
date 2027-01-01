import argparse
import os
from pathlib import Path

from checks.common.check_comments.check_comments import check
from checks.common.check_comments.comment_baseline import write_baseline
from checks.common.check_comments.comment_scan import scan
from checks.common.check_comments.directives import DetectionError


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
