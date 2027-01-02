import re
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

from checks.common.git_base import git
from checks.python.mutation_run.interface import (
    Failed,
    MutantCount,
    count_mutants,
    count_whole_file_mutants,
)

LIMIT = Fraction(9, 5)
REPO_NAME = re.compile(r"[:/]([^:/]+/[^:/]+?)(?:\.git)?/?$")


@dataclass(frozen=True)
class Budget:
    engine: int
    python: int


HUB = Budget(engine=135, python=135)
BUDGETS = {
    "eduardbargues/software-factory-example-home-repo": HUB,
    "eduardbargues/software-factory-example-grill-bot": Budget(engine=135, python=5000),
}


@dataclass(frozen=True)
class PrSize:
    engine: int
    python: int
    budget: Budget

    @property
    def times_the_budget(self) -> Fraction:
        return Fraction(self.engine, self.budget.engine) + Fraction(self.python, self.budget.python)

    @property
    def fits(self) -> bool:
        return self.times_the_budget <= LIMIT

    @property
    def message(self) -> str:
        if self.fits:
            return (
                f"{self.engine} engine mutants and {self.python} Python mutants, budget "
                f"{self.budget.engine} engine or {self.budget.python} Python mutants: "
                "within the budget"
            )
        if not self.python:
            return _over("engine", self.engine, self.budget.engine)
        if not self.engine:
            return _over("Python", self.python, self.budget.python)
        times = round(float(self.times_the_budget), 2)
        return (
            f"{self.engine} engine mutants and {self.python} Python mutants, budget "
            f"{self.budget.engine} engine or {self.budget.python} Python mutants, "
            f"{times} times the budget, limit {float(LIMIT)}: split this PR"
        )


def pr_size(repo: Path, base: str) -> PrSize | Failed:
    return _size_of(repo, count_mutants(repo, base))  # pragma: no mutate


def whole_file_size(repo: Path, base: str, also: list[str]) -> PrSize | Failed:
    return _size_of(repo, count_whole_file_mutants(repo, base, also))


def _size_of(repo: Path, count: MutantCount | Failed) -> PrSize | Failed:
    if isinstance(count, Failed):
        return count
    return PrSize(engine=count.engine, python=count.python, budget=budget_of(repo))


def budget_of(repo: Path) -> Budget:
    origin = git("remote", "get-url", "origin", cwd=repo).stdout.strip()
    named = REPO_NAME.search(origin)
    return BUDGETS.get(named.group(1).lower(), HUB) if named else HUB


def _over(language: str, mutants: int, budget: int) -> str:
    limit = int(LIMIT * budget)
    return f"{mutants} {language} mutants, budget {budget}, limit {limit}: split this PR"
