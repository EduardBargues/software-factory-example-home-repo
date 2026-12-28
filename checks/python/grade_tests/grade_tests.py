from dataclasses import dataclass
from pathlib import Path

from checks.common.git_base import known_commit, known_merge_base
from checks.python.grade_tests.changed_coverage import changed_coverage
from checks.python.mutation_run.interface import (
    Failed,
    Graded,
    NothingToGrade,
    Survivor,
    mutation_run,
)


@dataclass(frozen=True)
class GradedTests:
    commit: str
    caught: int
    gaps: tuple[Survivor, ...]
    coverage: float | None


@dataclass(frozen=True)
class NothingGraded:
    commit: str
    reason: str


@dataclass(frozen=True)
class Skipped:
    commit: str
    reason: str
    output: str


Grading = GradedTests | NothingGraded | Skipped


def grade_tests(repo: Path, base: str | None = None) -> Grading | None:
    commit = known_commit("HEAD", repo)
    if commit is None:
        return None
    compared_with = base or known_merge_base(repo)
    match mutation_run(repo, "changes", compared_with):
        case Graded(caught, survivors):
            coverage = changed_coverage(repo, compared_with) if compared_with else None
            return GradedTests(commit, caught, survivors, coverage)
        case NothingToGrade(reason):
            return NothingGraded(commit, reason)
        case Failed(reason, output):
            return Skipped(commit, reason, output)
