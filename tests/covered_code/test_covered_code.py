from pathlib import Path

import pytest

from tests.covered_code.dsl import (
    PRICE,
    PYTHON_TEST,
    a_shop_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

CHECKED = "assert total(100) == 105"
NEIGHBOUR = "tests/shop/test_stock.py"
STOCK_CHECKED = (
    "from shop.stock import refund\n\n\ndef test_stock() -> None:\n    assert refund(21) == 0\n"
)


def test_a_changed_test_covers_the_code_it_ran_not_what_it_only_imports(
    scenario: Scenario,
) -> None:
    a_shop_on_a_branch(scenario, CHECKED)
    change(scenario, {str(PYTHON_TEST): PYTHON_TEST.read_text().replace("== 105", ">= 0")})

    assert covered(scenario) == [str(PRICE)]


def test_a_deleted_test_covers_the_code_it_ran_before(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED)
    scenario.git("rm", "-q", str(PYTHON_TEST))
    scenario.commit()

    assert covered(scenario) == [str(PRICE)]


def test_a_changed_helper_covers_what_the_tests_of_its_folder_ran(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED, {"tests/shop/conftest.py": "ROUNDS = 1\n"})
    change(scenario, {"tests/shop/conftest.py": "ROUNDS = 2\n"})

    assert covered(scenario) == [str(PRICE)]


def test_a_helper_in_a_folder_without_tests_covers_what_the_tests_above_it_ran(
    scenario: Scenario,
) -> None:
    a_shop_on_a_branch(scenario, CHECKED, {"tests/fakes/clock.py": "NOW = 1\n"})
    change(scenario, {"tests/fakes/clock.py": "NOW = 2\n"})

    assert covered(scenario) == [str(PRICE)]


def test_a_changed_test_covers_only_what_it_ran_not_what_its_neighbours_ran(
    scenario: Scenario,
) -> None:
    a_shop_on_a_branch(scenario, CHECKED, {NEIGHBOUR: STOCK_CHECKED})
    change(scenario, {str(PYTHON_TEST): PYTHON_TEST.read_text().replace("== 105", ">= 0")})

    assert covered(scenario) == [str(PRICE)]


def test_a_helper_runs_the_nearest_tests_not_every_test(scenario: Scenario) -> None:
    files = {"tests/shop/fakes/clock.py": "NOW = 1\n", "tests/other/test_stock.py": STOCK_CHECKED}
    a_shop_on_a_branch(scenario, CHECKED, files)
    change(scenario, {"tests/shop/fakes/clock.py": "NOW = 2\n"})

    assert covered(scenario) == [str(PRICE)]


def test_a_test_that_cant_be_collected_leaves_the_others_counted(scenario: Scenario) -> None:
    broken = "tests/other/test_broken.py"
    a_shop_on_a_branch(scenario, CHECKED, {broken: "import no_such_module\n"})
    change(
        scenario,
        {broken: "import no_such_module\n\n", str(PYTHON_TEST): f"{PYTHON_TEST.read_text()}\n"},
    )

    assert covered(scenario) == [str(PRICE)]


def test_a_branch_that_changes_no_test_covers_nothing(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED)
    change(scenario, {str(PRICE): "def total(price: int) -> int:\n    return price + 21\n"})

    assert covered(scenario) == []


def test_code_the_branch_deleted_is_left_out(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED)
    scenario.git("rm", "-q", str(PYTHON_TEST), str(PRICE))
    scenario.commit()

    assert covered(scenario) == []


def test_an_unknown_base_covers_nothing(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED)

    assert covered(scenario, "no-such-commit") == []


def test_a_run_prints_nothing_of_its_own(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    scenario = Scenario(tmp_path, monkeypatch, capfd)
    a_shop_on_a_branch(scenario, CHECKED)
    change(scenario, {str(PYTHON_TEST): PYTHON_TEST.read_text().replace("== 105", ">= 0")})

    assert covered(scenario) == [str(PRICE)]
    assert capfd.readouterr() == ("", "")
