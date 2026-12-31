from pathlib import Path

from checks.python.mutation_run.interface import Graded, NothingToGrade, mutation_run
from tests.mutation_run.dsl import (
    ENGINE_PRICE,
    ENGINE_REFUND,
    ENGINE_STOCK,
    PRICE,
    REFUND,
    STOCK,
    given,
    then,
    when,
)
from tests.workdir import Scenario


def survivors(result: object) -> set[tuple[Path, int, bool | None]]:
    assert isinstance(result, Graded), result
    return {(found.file, found.line, found.new) for found in result.survivors}


def test_a_named_python_file_lists_only_its_own_survivors(scenario: Scenario) -> None:
    scenario.write({str(STOCK): REFUND})
    given.a_shop(scenario, test="total(100)")

    result = mutation_run(Path.cwd(), PRICE)

    assert survivors(result) == {(PRICE, 2, None)}
    assert isinstance(result, Graded)
    assert result.caught == 0


def test_a_named_engine_file_lists_only_its_own_survivors(scenario: Scenario) -> None:
    scenario.write({str(ENGINE_STOCK): ENGINE_REFUND})
    given.an_unchanged_engine_line_no_test_checks(scenario)

    result = mutation_run(Path.cwd(), ENGINE_PRICE)

    assert {(file, line) for file, line, _ in survivors(result)} == {(ENGINE_PRICE, 6)}


def test_a_named_file_needs_no_base_commit(scenario: Scenario) -> None:
    given.no_base_commit(scenario)

    result = mutation_run(Path.cwd(), PRICE)

    assert isinstance(result, Graded), result
    assert result.survivors == ()


def test_a_named_file_coverage_leaves_out_has_nothing_to_grade(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")

    result = mutation_run(Path.cwd(), Path("tests/test_price.py"))

    assert result == NothingToGrade("coverage doesn't count this file")


def test_the_command_grades_the_file_it_is_given(scenario: Scenario) -> None:
    scenario.write({str(STOCK): REFUND})
    given.a_shop(scenario, test="assert total(100) == 105")

    when.the_command_runs(scenario, "--file", str(STOCK))

    then.it_printed(
        scenario,
        "Mutation score: 0% (0 of 2 mutants caught)\n\n"
        "src/shop/stock.py:2 no test runs this\n"
        "--- src/shop/stock.py\n+++ src/shop/stock.py\n@@ -1,2 +1,2 @@\n"
        " def refund(price: int) -> int:\n-    return price - 21\n+    return price + 21\n\n"
        "src/shop/stock.py:2 no test runs this\n"
        "--- src/shop/stock.py\n+++ src/shop/stock.py\n@@ -1,2 +1,2 @@\n"
        " def refund(price: int) -> int:\n-    return price - 21\n+    return price - 22\n",
    )
