from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from checks.python.mutation_run.broken_copy import NO_TESTS, SURVIVED, Mutant


@dataclass(frozen=True)
class Score:
    caught: int
    total: int


@dataclass(frozen=True)
class NoEarlierScore:
    reason: str
    output: str


@dataclass(frozen=True)
class FileScore:
    file: Path
    now: Score
    before: Score | NoEarlierScore


def score_by_file(mutants: list[Mutant]) -> dict[str, Score]:
    total = Counter(mutant.file for mutant in mutants)
    missed = Counter(mutant.file for mutant in mutants if mutant.status in (SURVIVED, NO_TESTS))
    return {file: Score(total[file] - missed[file], total[file]) for file in total}
