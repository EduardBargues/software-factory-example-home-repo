import argparse
from pathlib import Path

from checks.python.mutation_run.mutation_run import (
    Failed,
    Graded,
    NothingToGrade,
    Survivor,
    mutation_run,
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="mutation-run",
        description="Break the code on purpose and list the breaks the tests miss.",
    )
    parser.add_argument(
        "--all", action="store_true", help="grade the whole repo, not only the lines you changed"
    )
    args = parser.parse_args(argv)
    result = mutation_run(Path.cwd(), "all" if args.all else "changes")
    print(_report(result))
    return 1 if isinstance(result, Failed) else 0


def _report(result: Graded | NothingToGrade | Failed) -> str:
    match result:
        case Failed(reason, output):
            return f"Mutation run failed: {reason}\n{output}".rstrip()
        case NothingToGrade(reason):
            return f"Nothing to grade: {reason}"
        case Graded(caught, survivors) as graded:
            total = caught + len(survivors)
            score = f"Mutation score: {int(graded.score)}% ({caught} of {total} mutants caught)"
            return "\n\n".join([score, *map(_survivor, survivors)])


def _survivor(survivor: Survivor) -> str:
    missed = "no test caught this" if survivor.reached else "no test runs this"
    return f"{survivor.file}:{survivor.line} {missed}\n{survivor.diff}"
