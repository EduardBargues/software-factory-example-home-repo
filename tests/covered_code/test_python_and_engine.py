from tests.covered_code.dsl import (
    ENGINE_PRICE,
    ENGINE_TEST,
    PRICE,
    PYTHON_TEST,
    TOTAL,
    an_engine_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

PYTHON_CHECKED = (
    "from shop.price import total\n\n\ndef test_price() -> None:\n    assert total(1) == 6\n"
)


def an_engine_beside_a_shop(scenario: Scenario) -> None:
    files = {"src/shop/__init__.py": "", str(PRICE): TOTAL, str(PYTHON_TEST): PYTHON_CHECKED}
    an_engine_on_a_branch(scenario, "assert.equal(total(100), 105)", files)


def test_a_changed_engine_test_runs_no_python_tests(scenario: Scenario) -> None:
    an_engine_beside_a_shop(scenario)
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text() + "\n"})

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_changed_python_and_engine_tests_cover_what_both_ran(scenario: Scenario) -> None:
    an_engine_beside_a_shop(scenario)
    change(
        scenario,
        {
            str(ENGINE_TEST): ENGINE_TEST.read_text() + "\n",
            str(PYTHON_TEST): PYTHON_TEST.read_text() + "\n",
        },
    )

    assert covered(scenario) == [str(ENGINE_PRICE), str(PRICE)]
