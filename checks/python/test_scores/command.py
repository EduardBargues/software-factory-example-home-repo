import argparse
import sys
from pathlib import Path

from checks.python.test_scores.scores import Blank, score_tests


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="test-scores",
        description="Score the tests of a merged change, one name=percentage line per score.",
    )
    parser.parse_args(argv)
    failed = False  # pragma: no mutate
    for name, score in score_tests(Path.cwd()):
        if isinstance(score, Blank):
            print(f"{name} is blank: {score.reason}\n{score.output}".rstrip(), file=sys.stderr)
            failed = failed or score.failed
        else:
            print(f"{name}={score}", flush=True)  # pragma: no mutate
    return 1 if failed else 0
