import argparse
from pathlib import Path

from checks.python.grading_budget.interface import budget_of
from checks.python.mutation_run.interface import Failed, count_file_mutants


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="check-mutant-cap",
        description="Fail a code file with more mutants than one PR can grade whole.",
    )
    parser.add_argument("files", nargs="*", help="the files to check")
    repo = Path.cwd()
    counted = count_file_mutants(repo, parser.parse_args(argv).files)
    if isinstance(counted, Failed):
        print(f"The mutants could not be listed: {counted.reason}\n{counted.output}".rstrip())
        return 2
    budget = budget_of(repo)  # pragma: no mutate
    over = [
        f"{file}: {mutants} {language} mutants, cap {cap}: split it along a seam"
        for language, counts, cap in (
            ("engine", counted.engine, budget.engine),
            ("Python", counted.python, budget.python),
        )
        for file, mutants in sorted(counts.items())
        if mutants > cap
    ]
    print("\n".join(over), end="\n" if over else "")
    return 1 if over else 0
