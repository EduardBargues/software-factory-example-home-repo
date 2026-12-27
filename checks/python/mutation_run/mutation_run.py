from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from checks.common.git_base import known_merge_base
from checks.python.mutation_run.changed_lines import changed_lines
from checks.python.mutation_run.mutmut_copy import Mutant, Stopped, break_a_copy
from checks.python.mutation_run.repo_settings import repo_settings

Scope = Literal["changes", "all"]

SURVIVED = ("survived", "no tests")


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


@dataclass(frozen=True)
class NothingToGrade:
    reason: str


@dataclass(frozen=True)
class Failed:
    reason: str
    output: str


def mutation_run(repo: Path, scope: Scope) -> Graded | NothingToGrade | Failed:
    settings = repo_settings(repo)
    lines = None
    if scope == "changes":
        base = known_merge_base(repo)
        if base is None:
            return Failed("no base commit to compare the changes with", "")
        changed = changed_lines(repo, base)
        lines = {file: changed[file] for file in changed if settings.counts(file)}
        if not lines:
            return NothingToGrade("no changed Python code that coverage counts")
    mutants = break_a_copy(repo, settings, lines)
    if isinstance(mutants, Stopped):
        return Failed(
            "the tests already fail" if mutants.by_the_tests else "mutmut failed", mutants.output
        )
    if not mutants:
        return NothingToGrade("nothing in this code can be broken")
    return _graded(mutants)


def _graded(mutants: list[Mutant]) -> Graded:
    survivors = tuple(
        Survivor(Path(mutant.file), mutant.line, mutant.diff, reached=mutant.status == "survived")
        for mutant in mutants
        if mutant.status in SURVIVED
    )
    return Graded(len(mutants) - len(survivors), survivors)
