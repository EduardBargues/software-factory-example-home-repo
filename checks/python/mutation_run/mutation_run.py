from collections.abc import Collection, Iterator
from dataclasses import dataclass
from pathlib import Path

from checks.common.git_base import git, known_commit, known_merge_base
from checks.python.mutation_run.broken_copy import SURVIVED, Lines, Mutant, Scope, Stopped
from checks.python.mutation_run.changed_lines import changed_lines
from checks.python.mutation_run.earlier_scores import earlier_scores
from checks.python.mutation_run.engine_code import engine_code
from checks.python.mutation_run.file_scores import FileScore, NoEarlierScore, score_by_file
from checks.python.mutation_run.mutmut_copy import break_a_python_copy, count_python_mutants
from checks.python.mutation_run.repo_settings import RepoSettings, repo_settings
from checks.python.mutation_run.stryker_copy import (
    break_an_engine_copy,
    count_engine_mutants,
    engine_packages,
)
from checks.python.repo_python import python_of

UNCOMPARED = NoEarlierScore("the caller compares it", "")


@dataclass(frozen=True)
class Survivor:
    file: Path
    line: int
    diff: str
    reached: bool
    new: bool | None


@dataclass(frozen=True)
class Graded:
    caught: int
    survivors: tuple[Survivor, ...]
    files: tuple[FileScore, ...]

    @property
    def score(self) -> float:
        return self.caught * 100 / (self.caught + len(self.survivors))


@dataclass(frozen=True)
class ChangedCode:
    python: Lines
    engine: Lines


@dataclass(frozen=True)
class MutantCount:
    engine: int
    python: int


@dataclass(frozen=True)
class NothingToGrade:
    reason: str


@dataclass(frozen=True)
class Failed:
    reason: str
    output: str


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
    python_lines: Lines | None = None
    engine_lines: Lines = {file: [] for file in engine_code(repo)}
    if isinstance(scope, Path):
        file = scope.as_posix()
        python_lines = {file: []} if settings.counts(file) else {}
        engine_lines = {file: []} if file in engine_lines else {}
        if not python_lines and not engine_lines:
            return NothingToGrade("coverage doesn't count this file")
        scope = "all"
    elif scope != "all":
        base = known_merge_base(repo) if base is None else known_commit(base, repo)
        if base is None:
            return Failed("no base commit to compare the changes with", "")
        changed = changed_code(repo, base, whole or ())
        python_lines, engine_lines = changed.python, changed.engine
        if scope == "changes":
            python_lines, engine_lines = _only_changed(python_lines), _only_changed(engine_lines)
        if not python_lines and not engine_lines:
            return NothingToGrade("no changed code that coverage counts")
    mutants: list[Mutant] = []
    for broken in _break_copies(repo, settings, python_lines, engine_lines, scope):
        if isinstance(broken, Stopped):
            return _failed(broken)
        mutants += broken
    if not mutants:
        return NothingToGrade("nothing in this code can be broken")
    files = _file_scores(repo, base, mutants, whole is None) if scope == "files" and base else ()
    return _graded(mutants, scope, files)


def count_mutants(repo: Path, base: str) -> MutantCount | Failed:
    return _count_mutants(repo, base, None)


def count_whole_file_mutants(repo: Path, base: str, also: Collection[str]) -> MutantCount | Failed:
    return _count_mutants(repo, base, also)


def _count_mutants(repo: Path, base: str, whole: Collection[str] | None) -> MutantCount | Failed:
    known = known_commit(base, repo)
    if known is None:
        return Failed("no base commit to compare the changes with", "")
    changed = changed_code(repo, known, whole or ())
    if whole is None:
        engine, python = _only_changed(changed.engine), _only_changed(changed.python)
    else:
        engine, python = _every_line(repo, changed.engine), _every_line(repo, changed.python)
    engine_count = count_engine_mutants(repo, engine_packages(repo), engine) if engine else 0
    if isinstance(engine_count, Stopped):
        return _failed(engine_count)
    python_count = (
        count_python_mutants(repo, python_of(repo), repo_settings(repo), python) if python else 0
    )
    if isinstance(python_count, Stopped):
        return _failed(python_count)
    return MutantCount(engine=engine_count, python=python_count)


def code_to_grade(repo: Path) -> list[str]:
    settings = repo_settings(repo)
    listed = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", cwd=repo).stdout
    python = [
        file for file in listed.split("\0") if settings.counts(file) and (repo / file).is_file()
    ]
    return sorted([*python, *engine_code(repo)])


def changed_code(repo: Path, base: str, whole: Collection[str] = ()) -> ChangedCode:
    settings = repo_settings(repo)
    named = {file: list[int]() for file in whole if (repo / file).is_file()}
    changed = {**named, **changed_lines(repo, base)}
    return ChangedCode(
        python={file: changed[file] for file in changed if settings.counts(file)},
        engine={file: changed[file] for file in engine_code(repo) if file in changed},
    )


def _every_line(repo: Path, lines: Lines) -> Lines:
    return {
        file: list(range(1, len((repo / file).read_bytes().splitlines()) + 1)) for file in lines
    }


def _only_changed(lines: Lines) -> Lines:
    return {file: changed for file, changed in lines.items() if changed}


def _failed(broken: Stopped) -> Failed:
    reason = "the tests already fail" if broken.by_the_tests else f"{broken.tool} failed"
    return Failed(reason, broken.output)


def _file_scores(
    repo: Path, base: str, mutants: list[Mutant], compared: bool
) -> tuple[FileScore, ...]:
    now = score_by_file(mutants)
    before = earlier_scores(repo, base, list(now)) if compared else dict.fromkeys(now, UNCOMPARED)
    return tuple(FileScore(Path(file), now[file], before[file]) for file in sorted(now))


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


def _graded(mutants: list[Mutant], scope: Scope, files: tuple[FileScore, ...]) -> Graded:
    survivors = tuple(
        Survivor(
            Path(mutant.file),
            mutant.line,
            mutant.diff,
            reached=mutant.status == SURVIVED,
            new=None if scope == "all" else mutant.new,
        )
        for mutant in mutants
        if mutant.survived
    )
    return Graded(len(mutants) - len(survivors), survivors, files)
