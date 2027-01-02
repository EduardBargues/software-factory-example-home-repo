from checks.python.check_mutant_cap.interface import main
from tests.shop_mutants import a_shop_on_a_branch, engine_mutants, python_mutants
from tests.workdir import Outcome, Scenario


def test_python_files_alone_need_no_engine_packages(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, listable=False)
    scenario.write({"src/shop/stock.py": python_mutants(2)})
    scenario.run(main, ["src/shop/stock.py"])

    assert scenario.outcome == Outcome(0, "")


def test_engine_files_alone_list_no_python_mutants(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"sandcastle/stock.ts": engine_mutants(2), "src/shop/stock.py": "def price(:\n"})
    scenario.run(main, ["sandcastle/stock.ts"])

    assert scenario.outcome == Outcome(0, "")
