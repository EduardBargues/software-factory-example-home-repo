import argparse
from pathlib import Path

from checks.python.mutation_run.mutation_run import mutation_run
from checks.python.mutation_run.run_report import run_report
from checks.python.mutation_run.run_results import Failed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="mutation-run",
        description="Break the code on purpose and list the breaks the tests miss.",
    )
    scope = parser.add_mutually_exclusive_group()
    scope.set_defaults(scope="changes")
    scope.add_argument(
        "--touched-files",
        dest="scope",
        action="store_const",
        const="files",
        help="grade the whole of each file you touched, before and after the change",
    )
    scope.add_argument(
        "--all",
        dest="scope",
        action="store_const",
        const="all",
        help="grade the whole repo, not only the lines you changed",
    )
    scope.add_argument(
        "--file",
        type=Path,
        metavar="PATH",
        help="grade the whole of one file, whatever the branch changed",
    )
    args = parser.parse_args(argv)
    result = mutation_run(Path.cwd(), args.file or args.scope)
    print(run_report(result))
    return 1 if isinstance(result, Failed) else 0
