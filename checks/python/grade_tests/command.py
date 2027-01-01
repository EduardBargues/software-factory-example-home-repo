import argparse
import json
import sys
from pathlib import Path

from checks.python.grade_tests.grade_tests import (
    GradedTests,
    Grading,
    NothingGraded,
    Skipped,
    grade_tests,
)
from checks.python.mutation_run.interface import FileScore


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="grade-tests",
        description="Grade the tests of the changed lines and print the grading as JSON.",
    )
    parser.add_argument("base", nargs="?", help="the commit to compare with, such as HEAD^")
    grading = grade_tests(Path.cwd(), parser.parse_args(argv).base)
    if grading is None:
        print("no commit to grade", file=sys.stderr)
        return 1
    if isinstance(grading, Skipped):
        print(grading.output, file=sys.stderr)
    print(json.dumps(_as_json(grading)))
    return 0


def _as_json(grading: Grading) -> dict[str, object]:
    match grading:
        case GradedTests(commit, caught, gaps, coverage, files):
            return {
                "result": "graded",
                "commit": commit,
                "caught": caught,
                "coverage": coverage,
                "gaps": [
                    {
                        "file": gap.file.as_posix(),
                        "line": gap.line,
                        "diff": gap.diff,
                        "reached": gap.reached,
                    }
                    for gap in gaps
                ],
                "files": None
                if files is None
                else [
                    {
                        "file": score.file.as_posix(),
                        "caught": score.now.caught,
                        "total": score.now.total,
                    }
                    for score in files
                ],
            }
        case NothingGraded(commit, reason):
            return {"result": "nothing-to-grade", "commit": commit, "reason": reason}
        case Skipped(commit, reason):
            return {"result": "skipped", "commit": commit, "reason": reason}


def _file_score(score: FileScore) -> dict[str, object]:
    return {"file": score.file.as_posix(), "caught": score.now.caught, "total": score.now.total}
