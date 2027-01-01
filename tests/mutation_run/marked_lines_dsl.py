from pathlib import Path

from checks.python.mutation_run.interface import Graded
from tests.mutation_run.dsl import (
    ENGINE_PRICE,
    ENGINE_REFUND,
    ENGINE_TOTAL,
    PRICE,
    REFUND,
    TOTAL,
    Result,
)
from tests.mutation_run.dsl import given as shop
from tests.workdir import Scenario


class _Given:
    def a_marked_line_beside_a_changed_one_no_test_checks(self, scenario: Scenario) -> None:
        shop.a_shop_on_a_branch(
            scenario, price=f"{TOTAL}\n\n{REFUND}", test="total(100)\n    refund(100)"
        )
        shop.tax_is_added()
        _replace(PRICE, "price + 21", "price + 21  # pragma: no mutate")
        _replace(PRICE, "price - 21", "price - 5")
        scenario.commit()

    def a_marked_engine_line_beside_a_changed_one_no_test_checks(self, scenario: Scenario) -> None:
        shop.an_engine_on_a_branch(
            scenario,
            price=f"{ENGINE_TOTAL}\n{ENGINE_REFUND}",
            test="total(100);\n  refund(100)",
        )
        shop.tax_is_added(ENGINE_PRICE)
        _replace(
            ENGINE_PRICE,
            "  return price + 21",
            "  // Stryker disable next-line all: the tax is noise\n  return price + 21",
        )
        _replace(ENGINE_PRICE, "price - 21", "price - 5")
        scenario.commit()


class _Then:
    def it_listed_only_the_unmarked_line_as_a_survivor(self, result: Result) -> None:
        self._it_listed_only(result, PRICE, 6)

    def it_listed_only_the_unmarked_engine_line_as_a_survivor(self, result: Result) -> None:
        self._it_listed_only(result, ENGINE_PRICE, 7)

    def _it_listed_only(self, result: Result, file: Path, line: int) -> None:
        assert isinstance(result, Graded), result
        assert result.caught == 0
        assert {(found.file, found.line) for found in result.survivors} == {(file, line)}


def _replace(path: Path, old: str, new: str) -> None:
    path.write_text(path.read_text(encoding="utf-8").replace(old, new), encoding="utf-8")


given = _Given()
then = _Then()
