from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

from checks.python.mutation_run.interface import changed_code

ENGINE_BUDGET = 120
PYTHON_BUDGET = 40
LIMIT = Fraction(9, 5)


@dataclass(frozen=True)
class PrSize:
    engine: int
    python: int

    @property
    def times_the_budget(self) -> Fraction:
        return Fraction(self.engine, ENGINE_BUDGET) + Fraction(self.python, PYTHON_BUDGET)

    @property
    def fits(self) -> bool:
        return self.times_the_budget <= LIMIT

    @property
    def message(self) -> str:
        if self.fits:
            return f"{self.engine} engine lines and {self.python} Python lines: within the budget"
        if not self.python:
            return f"{self.engine} engine lines, limit {LIMIT * ENGINE_BUDGET}: split this PR"
        if not self.engine:
            return f"{self.python} Python lines, limit {LIMIT * PYTHON_BUDGET}: split this PR"
        times = round(float(self.times_the_budget), 2)
        return (
            f"{self.engine} engine lines and {self.python} Python lines, "
            f"{times} times the budget, limit {float(LIMIT)}: split this PR"
        )


def pr_size(repo: Path, base: str) -> PrSize:
    python_lines, engine_lines = changed_code(repo, base)
    return PrSize(
        engine=sum(len(lines) for lines in engine_lines.values()),
        python=sum(len(lines) for lines in python_lines.values()),
    )
