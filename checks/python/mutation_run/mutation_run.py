from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from checks.common.git_base import known_commit, known_merge_base
from checks.python.mutation_run.broken_copy import NO_TESTS, SURVIVED, Lines, Mutant, Stopped
from checks.python.mutation_run.changed_lines import changed_lines
from checks.python.mutation_run.engine_code import engine_code
from checks.python.mutation_run.mutmut_copy import break_a_python_copy
from checks.python.mutation_run.repo_settings import RepoSettings, repo_settings
from checks.python.mutation_run.stryker_copy import break_an_engine_copy

Scope = Literal["changes", "all"]


@dataclass(frozen=True)
class Survivor:
    file: Path
    line: int
    diff: str
    reached: bool


@dataclass(frozen=True)
class Graded:
    caught: int
    survivors: tuple[Survivor, ...]

    @property
    def score(self) -> float:
        return self.caught * 100 / (self.caught + len(self.survivors))


@dataclass(frozen=True)
class NothingToGrade:
    reason: str


@dataclass(frozen=True)
class Failed:
    reason: str
    output: str


def mutation_run(
    repo: Path, scope: Scope, base: str | None = None
) -> Graded | NothingToGrade | Failed:
    settings = repo_settings(repo)
    engine = engine_code(repo)
    python_lines = engine_lines = None
    if scope == "changes":
        base = known_merge_base(repo) if base is None else known_commit(base, repo)
        if base is None:
            return Failed("no base commit to compare the changes with", "")
        changed = changed_lines(repo, base)
        python_lines = {file: changed[file] for file in changed if settings.counts(file)}
        engine_lines = {file: changed[file] for file in engine if changed.get(file)}
        if not python_lines and not engine_lines:
            return NothingToGrade("no changed code that coverage counts")
    mutants: list[Mutant] = []
    for broken in _break_copies(repo, settings, python_lines, engine, engine_lines):
        if isinstance(broken, Stopped):
            reason = "the tests already fail" if broken.by_the_tests else f"{broken.tool} failed"
            return Failed(reason, broken.output)
        mutants += broken
    if not mutants:
        return NothingToGrade("nothing in this code can be broken")
    return _graded(mutants)


def _break_copies(
    repo: Path,
    settings: RepoSettings,
    python_lines: Lines | None,
    engine: list[str],
    engine_lines: Lines | None,
) -> Iterator[list[Mutant] | Stopped]:
    if engine and engine_lines != {}:
        yield break_an_engine_copy(repo, list(engine_lines or engine), engine_lines)
    if python_lines != {}:
        yield break_a_python_copy(repo, settings, python_lines)


def _graded(mutants: list[Mutant]) -> Graded:
    survivors = tuple(
        Survivor(Path(mutant.file), mutant.line, mutant.diff, reached=mutant.status == SURVIVED)
        for mutant in mutants
        if mutant.status in (SURVIVED, NO_TESTS)
    )
    return Graded(len(mutants) - len(survivors), survivors)
