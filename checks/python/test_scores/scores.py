import subprocess
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from checks.python.mutation_run.interface import (
    Failed,
    Graded,
    NothingToGrade,
    Scope,
    mutation_run,
)
from checks.python.repo_python import python_of


@dataclass(frozen=True)
class Blank:
    reason: str
    output: str
    failed: bool


def test_scores(repo: Path, base: str) -> Iterator[tuple[str, str | Blank]]:
    yield "coverage", _coverage(repo)
    yield "changed_mutation_score", _mutation_score(repo, "changes", base)
    yield "mutation_score", _mutation_score(repo, "all")


def _coverage(repo: Path) -> str | Blank:
    tests = _run(repo, "pytest", "--cov-fail-under=0")
    if tests.returncode != 0:
        return Blank("the tests already fail", tests.stdout, failed=True)
    report = _run(repo, "coverage", "report", "--format=total", "--fail-under=0")
    if report.returncode != 0:
        return Blank("the repo doesn't measure it", report.stdout, failed=True)
    return report.stdout.strip()


def _run(repo: Path, module: str, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(python_of(repo)), "-m", module, *args],
        cwd=repo,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        check=False,
    )


def _mutation_score(repo: Path, scope: Scope, base: str | None = None) -> str | Blank:
    match mutation_run(repo, scope, base):
        case Graded(caught, survivors):
            return f"{caught * 100 / (caught + len(survivors)):.2f}"
        case NothingToGrade(reason):
            return Blank(reason, "", failed=False)
        case Failed(reason, output):
            return Blank(reason, output, failed=True)
