import argparse
from pathlib import Path

from checks.python.mutation_run.file_scores import FileScore, NoEarlierScore, Score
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
    print(_report(result))
    return 1 if isinstance(result, Failed) else 0


def _report(result: Graded | NothingToGrade | Failed) -> str:
    match result:
        case Failed(reason, output):
            return f"Mutation run failed: {reason}\n{output}".rstrip()
        case NothingToGrade(reason):
            return f"Nothing to grade: {reason}"
        case Graded(caught, survivors, files) as graded:
            total = caught + len(survivors)
            score = f"Mutation score: {int(graded.score)}% ({caught} of {total} mutants caught)"
            scores = "\n".join(map(_file_score, files))
            blocks = [score, scores, *map(_survivor, survivors), *_earlier_failures(files)]
            return "\n\n".join(filter(None, blocks))


def _file_score(score: FileScore) -> str:
    match score.before:
        case Score() as before:
            earlier = f"before the change {_percentage(before)}"
        case NoEarlierScore(reason):
            earlier = f"no earlier score: {reason}"
    return f"{score.file}: {_percentage(score.now)}, {earlier}"


def _percentage(score: Score) -> str:
    return f"{score.caught * 100 // score.total}% ({score.caught} of {score.total})"


def _earlier_failures(files: tuple[FileScore, ...]) -> list[str]:
    outputs = [
        f"No earlier score: {file.before.reason}\n{file.before.output}".rstrip()
        for file in files
        if isinstance(file.before, NoEarlierScore) and file.before.output
    ]
    return list(dict.fromkeys(outputs))


def _survivor(survivor: Survivor) -> str:
    missed = "no test caught this" if survivor.reached else "no test runs this"
    age = {True: " (new)", False: " (old)", None: ""}[survivor.new]
    return f"{survivor.file}:{survivor.line} {missed}{age}\n{survivor.diff}"
