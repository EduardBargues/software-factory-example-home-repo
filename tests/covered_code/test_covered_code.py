from pathlib import Path

from checks.python.covered_code.interface import covered_code
from tests.mutation_run.dsl import (
    PRICE,
    REFUND,
    STOCK,
    given,
    remember_working_tree,
    then,
)
from tests.workdir import Scenario

PYTHON_TEST = Path("tests/test_price.py")


def covered(scenario: Scenario) -> list[str]:
    remember_working_tree(scenario)
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    found = covered_code(repo, "origin/main")
    scenario.monkeypatch.chdir(repo)
    then.the_working_tree_was_unchanged(scenario)
    return found


def a_shop_whose_test_imports_stock(scenario: Scenario) -> None:
    given.a_shop(scenario, test="assert total(100) == 105")
    text = PYTHON_TEST.read_text(encoding="utf-8")
    scenario.write({str(STOCK): REFUND, str(PYTHON_TEST): f"import shop.stock\n{text}"})
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()


def test_a_changed_test_covers_the_code_it_ran(scenario: Scenario) -> None:
    a_shop_whose_test_imports_stock(scenario)
    PYTHON_TEST.write_text(PYTHON_TEST.read_text(encoding="utf-8").replace("== 105", ">= 0"))
    scenario.commit()

    assert covered(scenario) == [str(PRICE)]


def test_a_deleted_test_covers_the_code_it_ran_before(scenario: Scenario) -> None:
    a_shop_whose_test_imports_stock(scenario)
    scenario.git("rm", "-q", str(PYTHON_TEST))
    scenario.commit()

    assert covered(scenario) == [str(PRICE)]


def test_a_changed_test_helper_covers_the_code_its_directorys_tests_ran(
    scenario: Scenario,
) -> None:
    scenario.write({"tests/conftest.py": "ROUNDS = 1\n"})
    given.a_shop_on_a_branch(scenario, test="total(100)")
    scenario.write({"tests/conftest.py": "ROUNDS = 2\n"})
    scenario.commit()

    assert covered(scenario) == [str(PRICE)]


def test_a_branch_that_changes_no_test_covers_nothing(scenario: Scenario) -> None:
    given.a_changed_line_no_test_checks(scenario)

    assert covered(scenario) == []


def test_code_the_branch_deleted_is_left_out(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, test="total(100)")
    scenario.git("rm", "-q", str(PYTHON_TEST), str(PRICE))
    scenario.commit()

    assert covered(scenario) == []


def test_an_unknown_base_covers_nothing(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, test="total(100)")

    assert covered_code(Path.cwd(), "no-such-commit") == []
