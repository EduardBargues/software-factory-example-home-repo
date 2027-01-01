from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from checks.python.repo_python import run_module


@dataclass(frozen=True)
class Blank:
    reason: str
    output: str
    failed: bool


def score_tests(repo: Path) -> Iterator[tuple[str, str | Blank]]:
    yield "coverage", _coverage(repo)


def _coverage(repo: Path) -> str | Blank:
    tests = run_module(repo, "pytest", "--cov-fail-under=0")
    if tests.returncode != 0:
        return Blank("the tests already fail", tests.stdout, failed=True)
    report = run_module(repo, "coverage", "report", "--format=total", "--fail-under=0")
    if report.returncode != 0:
        return Blank("the repo doesn't measure it", report.stdout, failed=True)
    return report.stdout.strip()
