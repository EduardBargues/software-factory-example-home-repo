import argparse
import sys
from pathlib import Path

from checks.python.test_scores.scores import Blank, test_scores


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="test-scores",
        description="Score the tests of a merged change, one name=percentage line per score.",
    )
    parser.add_argument("base", help="the commit before the change, such as HEAD^")
    args = parser.parse_args(argv)
    failed = False
    for name, score in test_scores(Path.cwd(), args.base):
        if isinstance(score, Blank):
            print(f"{name} is blank: {score.reason}\n{score.output}".rstrip(), file=sys.stderr)
            failed = failed or score.failed
        else:
            print(f"{name}={score}", flush=True)
    return 1 if failed else 0
