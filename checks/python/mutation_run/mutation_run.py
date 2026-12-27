from dataclasses import dataclass
from pathlib import Path
from typing import Literal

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


@dataclass(frozen=True)
class NothingToGrade:
    reason: str


@dataclass(frozen=True)
class Failed:
    reason: str
    output: str


def mutation_run(repo: Path, scope: Scope) -> Graded | NothingToGrade | Failed:
    raise NotImplementedError
