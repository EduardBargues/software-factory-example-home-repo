import json

import pytest

from checks.python.grading_budget.interface import main
from tests.workdir import Outcome, Scenario

PYPROJECT = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]

[tool.coverage.run]
omit = ["src/shop/cli.py"]
"""
ENGINE_SETTINGS = {"floor": 90, "composition_roots": ["cli.ts"]}


def a_shop_on_a_branch(scenario: Scenario) -> None:
    scenario.write(
        {
            "pyproject.toml": PYPROJECT,
            "sandcastle/coverage-floor.json": json.dumps(ENGINE_SETTINGS),
            "src/shop/__init__.py": "",
            "sandcastle/price.ts": "export const price = 1;\n",
        }
    )
    scenario.commit()


def python_lines(count: int) -> str:
    return "".join(f"price_{n} = {n}\n" for n in range(count))


def engine_lines(count: int) -> str:
    return "".join(f"export const price{n} = {n};\n" for n in range(count))


def checked(scenario: Scenario, files: dict[str, str]) -> Outcome:
    a_shop_on_a_branch(scenario)
    scenario.write(files)
    scenario.commit()
    scenario.run(main, ["HEAD^"])
    return scenario.outcome


@pytest.mark.parametrize(
    "files",
    [
        {"sandcastle/stock.ts": engine_lines(100)},
        {"src/shop/stock.py": python_lines(45)},
        {"src/shop/stock.py": python_lines(60)},
        {"src/shop/stock.py": python_lines(72)},
        {"sandcastle/stock.ts": engine_lines(216)},
    ],
)
def test_a_pr_within_the_limit_passes(scenario: Scenario, files: dict[str, str]) -> None:
    assert checked(scenario, files).code == 0


def test_a_pr_over_the_python_limit_is_refused(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_lines(80)})

    assert outcome == Outcome(1, "80 Python lines, limit 72: split this PR\n")


def test_a_pr_over_the_engine_limit_is_refused(scenario: Scenario) -> None:
    outcome = checked(scenario, {"sandcastle/stock.ts": engine_lines(217)})

    assert outcome == Outcome(1, "217 engine lines, limit 216: split this PR\n")


def test_a_pr_over_the_limit_in_both_names_both(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {"sandcastle/stock.ts": engine_lines(150), "src/shop/stock.py": python_lines(30)},
    )

    assert outcome == Outcome(
        1, "150 engine lines and 30 Python lines, 2.0 times the budget, limit 1.8: split this PR\n"
    )


def test_lines_coverage_leaves_out_are_not_counted(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {
            "src/shop/cli.py": python_lines(80),
            "tests/test_stock.py": python_lines(80),
            "sandcastle/cli.ts": engine_lines(300),
            "sandcastle/tests/stock.test.ts": engine_lines(300),
        },
    )

    assert outcome.code == 0


def test_a_pr_that_only_moves_code_counts_no_lines(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"src/shop/price.py": f"tax = 21\n{python_lines(80)}"})
    scenario.commit()
    scenario.write({"src/shop/price.py": "tax = 21\n", "src/shop/stock.py": python_lines(80)})
    scenario.commit()

    scenario.run(main, ["HEAD^"])

    assert scenario.outcome == Outcome(0, "0 engine lines and 0 Python lines: within the budget\n")


def test_a_pr_that_only_moves_engine_code_counts_no_lines(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"sandcastle/price.ts": f"export const tax = 21;\n{engine_lines(250)}"})
    scenario.commit()
    scenario.write(
        {
            "sandcastle/price.ts": "export const tax = 21;\n",
            "sandcastle/stock.ts": engine_lines(250),
        }
    )
    scenario.commit()

    scenario.run(main, ["HEAD^"])

    assert scenario.outcome == Outcome(0, "0 engine lines and 0 Python lines: within the budget\n")
