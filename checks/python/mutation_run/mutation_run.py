from collections.abc import Collection, Iterator
from pathlib import Path

from checks.python.mutation_run.broken_copy import Lines, Mutant, Scope, Stopped
from checks.python.mutation_run.compared_scores import compared_scores
from checks.python.mutation_run.file_scores import FileScore
from checks.python.mutation_run.lines_to_break import LinesToBreak, lines_to_break
from checks.python.mutation_run.mutmut_copy import break_a_python_copy
from checks.python.mutation_run.repo_settings import RepoSettings, repo_settings
from checks.python.mutation_run.run_results import Failed, Graded, NothingToGrade, failed, graded
from checks.python.mutation_run.stryker_copy import break_an_engine_copy, engine_packages
from checks.python.repo_python import python_of


def mutation_run(
    repo: Path, scope: Scope | Path, base: str | None = None
) -> Graded | NothingToGrade | Failed:
    return _mutation_run(repo, scope, base, None)


def grade_whole_files(
    repo: Path, base: str | None, also: Collection[str]
) -> Graded | NothingToGrade | Failed:
    return _mutation_run(repo, "files", base, also)


def _mutation_run(
    repo: Path, scope: Scope | Path, base: str | None, whole: Collection[str] | None
) -> Graded | NothingToGrade | Failed:
    settings = repo_settings(repo)
    chosen = lines_to_break(repo, settings, scope, base, whole)
    if not isinstance(chosen, LinesToBreak):
        return chosen
    mutants: list[Mutant] = []
    for broken in _break_copies(repo, settings, chosen.python, chosen.engine, chosen.scope):
        if isinstance(broken, Stopped):
            return failed(broken)
        mutants += broken
    if not mutants:
        return NothingToGrade("nothing in this code can be broken")
    files: tuple[FileScore, ...] = ()
    if chosen.scope == "files" and chosen.base:
        files = compared_scores(repo, chosen.base, mutants, whole is None)
    return graded(mutants, chosen.scope, files)


def _break_copies(
    repo: Path,
    settings: RepoSettings,
    python_lines: Lines | None,
    engine_lines: Lines,
    scope: Scope,
) -> Iterator[list[Mutant] | Stopped]:
    if engine_lines:
        yield break_an_engine_copy(repo, engine_packages(repo), engine_lines, scope)
    if python_lines != {}:
        yield break_a_python_copy(repo, python_of(repo), settings, python_lines, scope)
