from dataclasses import dataclass
from pathlib import Path

from checks.python.mutation_run.broken_copy import SURVIVED, Mutant, Scope, Stopped
from checks.python.mutation_run.file_scores import FileScore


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


def failed(broken: Stopped) -> Failed:
    reason = "the tests already fail" if broken.by_the_tests else f"{broken.tool} failed"
    return Failed(reason, broken.output)


def graded(mutants: list[Mutant], scope: Scope, files: tuple[FileScore, ...]) -> Graded:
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
