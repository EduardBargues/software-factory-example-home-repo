import argparse
from pathlib import Path

from checks.python.grading_budget.grading_budget import pr_size


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="grading-budget",
        description="Count a PR's changed lines and fail when they are over the grading budget.",
    )
    parser.add_argument("base", help="the commit the PR is compared with")
    size = pr_size(Path.cwd(), parser.parse_args(argv).base)
    print(size.message)
    return 0 if size.fits else 1
