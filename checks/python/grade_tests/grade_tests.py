from dataclasses import dataclass
from pathlib import Path

from checks.common.git_base import known_commit, known_merge_base
from checks.python.covered_code.interface import covered_code
from checks.python.grade_tests.changed_coverage import changed_coverage
from checks.python.grading_budget.interface import PrSize, whole_file_size
from checks.python.mutation_run.interface import (
    Failed,
    FileScore,
    Graded,
    NothingToGrade,
    Survivor,
    grade_whole_files,
    mutation_run,
)


@dataclass(frozen=True)
class GradedTests:
    commit: str
    caught: int
    gaps: tuple[Survivor, ...]
    coverage: float | None
    files: tuple[FileScore, ...] | None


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
    coverage = changed_coverage(repo, compared_with) if compared_with else None
    match _mutation_run(repo, compared_with):
        case Graded(caught, survivors, files), whole:
            gaps = tuple(survivor for survivor in survivors if survivor.new)
            return GradedTests(commit, caught, gaps, coverage, files if whole else None)
        case NothingToGrade(reason), _:
            return NothingGraded(commit, reason)
        case Failed(reason, output), _:
            return Skipped(commit, reason, output)


def _mutation_run(repo: Path, base: str | None) -> tuple[Graded | NothingToGrade | Failed, bool]:
    if base is not None:
        also = covered_code(repo, base)
        size = whole_file_size(repo, base, also)
        if isinstance(size, PrSize) and size.times_the_budget <= 1:
            return grade_whole_files(repo, base, also), True
    return mutation_run(repo, "changes", base), False
