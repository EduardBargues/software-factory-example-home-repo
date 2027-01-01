import argparse
from pathlib import Path

from checks.python.grading_budget.grading_budget import pr_size
from checks.python.mutation_run.interface import Failed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="grading-budget",
        description="Count a PR's mutants and fail when they are over the grading budget.",
    )
    parser.add_argument("base", help="the commit the PR is compared with")
    size = pr_size(Path.cwd(), parser.parse_args(argv).base)
    if isinstance(size, Failed):
        print(f"The mutants could not be listed: {size.reason}\n{size.output}".rstrip())
        return 2
    print(size.message)
    return 0 if size.fits else 1
