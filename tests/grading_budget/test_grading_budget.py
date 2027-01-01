import json
import sys
from pathlib import Path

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
MUTANTS_PER_FUNCTION = 2
ENGINE_PACKAGES = Path(sys.prefix).parent / "sandcastle/node_modules"


def a_shop_on_a_branch(scenario: Scenario) -> None:
    scenario.write(
        {
            ".gitignore": "node_modules\n",
            "pyproject.toml": PYPROJECT,
            "sandcastle/package.json": '{"type": "module"}\n',
            "sandcastle/coverage-floor.json": json.dumps(ENGINE_SETTINGS),
            "src/shop/__init__.py": "",
            "sandcastle/price.ts": "export const price = 1;\n",
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    Path("sandcastle/node_modules").symlink_to(ENGINE_PACKAGES)


def python_mutants(count: int) -> str:
    return "".join(
        f"def price_{n}(p):\n    return p + {n}\n\n" for n in range(count // MUTANTS_PER_FUNCTION)
    )


def engine_mutants(count: int) -> str:
    return "".join(
        f"export function price{n}(p: number): number {{\n  return p + {n};\n}}\n"
        for n in range(count // MUTANTS_PER_FUNCTION)
    )


def checked(scenario: Scenario, files: dict[str, str], origin: str | None = None) -> Outcome:
    a_shop_on_a_branch(scenario)
    if origin:
        scenario.git("remote", "set-url", "origin", origin)
    scenario.write(files)
    scenario.commit()
    scenario.run(main, ["HEAD^"])
    return scenario.outcome


def test_a_pr_within_the_budget_reports_its_mutants_and_the_budget(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {"sandcastle/stock.ts": engine_mutants(20), "src/shop/stock.py": python_mutants(10)},
    )

    assert outcome == Outcome(
        0,
        "20 engine mutants and 10 Python mutants, "
        "budget 135 engine or 135 Python mutants: within the budget\n",
    )


@pytest.mark.parametrize(
    "files",
    [
        {"sandcastle/stock.ts": engine_mutants(242)},
        {"src/shop/stock.py": python_mutants(242)},
        {"sandcastle/stock.ts": engine_mutants(120), "src/shop/stock.py": python_mutants(120)},
    ],
)
def test_a_pr_within_the_limit_passes(scenario: Scenario, files: dict[str, str]) -> None:
    assert checked(scenario, files).code == 0


def test_a_pr_over_the_engine_limit_is_refused(scenario: Scenario) -> None:
    outcome = checked(scenario, {"sandcastle/stock.ts": engine_mutants(244)})

    assert outcome == Outcome(1, "244 engine mutants, budget 135, limit 243: split this PR\n")


def test_a_pr_over_the_python_limit_is_refused(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(244)})

    assert outcome == Outcome(1, "244 Python mutants, budget 135, limit 243: split this PR\n")


def test_a_pr_over_the_limit_in_both_names_both(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {"sandcastle/stock.ts": engine_mutants(200), "src/shop/stock.py": python_mutants(80)},
    )

    assert outcome == Outcome(
        1,
        "200 engine mutants and 80 Python mutants, "
        "budget 135 engine or 135 Python mutants, "
        "2.07 times the budget, limit 1.8: split this PR\n",
    )


@pytest.mark.parametrize(
    "origin",
    [
        "https://github.com/EduardBargues/software-factory-example-grill-bot.git",
        "https://github.com/EduardBargues/software-factory-example-grill-bot",
        "https://github.com/eduardbargues/Software-Factory-Example-Grill-Bot/",
        "git@github.com:EduardBargues/software-factory-example-grill-bot.git",
    ],
)
def test_each_repo_has_its_own_budget(scenario: Scenario, origin: str) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(244)}, origin=origin)

    assert outcome == Outcome(
        0,
        "0 engine mutants and 244 Python mutants, "
        "budget 135 engine or 5000 Python mutants: within the budget\n",
    )


def test_only_the_mutants_of_changed_lines_are_counted(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"src/shop/stock.py": python_mutants(300)})
    scenario.commit()
    added = "def refund(p):\n    return p - 21\n\n\ndef tax(p):\n    return p * 21\n"
    scenario.write({"src/shop/stock.py": f"{python_mutants(300)}{added}"})
    scenario.commit()

    scenario.run(main, ["HEAD^"])

    assert scenario.outcome.output.startswith("0 engine mutants and 4 Python mutants")


def test_code_coverage_leaves_out_is_not_counted(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {
            "src/shop/cli.py": python_mutants(300),
            "tests/test_stock.py": python_mutants(300),
            "sandcastle/cli.ts": engine_mutants(300),
            "sandcastle/tests/stock.test.ts": engine_mutants(300),
        },
    )

    assert outcome.output.startswith("0 engine mutants and 0 Python mutants")


def test_a_pr_that_only_moves_code_counts_no_mutants(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"src/shop/price.py": f"tax = 21\n{python_mutants(300)}"})
    scenario.commit()
    scenario.write({"src/shop/price.py": "tax = 21\n", "src/shop/stock.py": python_mutants(300)})
    scenario.commit()

    scenario.run(main, ["HEAD^"])

    assert scenario.outcome.output.startswith("0 engine mutants and 0 Python mutants")


def test_a_pr_that_only_moves_engine_code_counts_no_mutants(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"sandcastle/price.ts": f"export const tax = 21;\n{engine_mutants(300)}"})
    scenario.commit()
    scenario.write(
        {
            "sandcastle/price.ts": "export const tax = 21;\n",
            "sandcastle/stock.ts": engine_mutants(300),
        }
    )
    scenario.commit()

    scenario.run(main, ["HEAD^"])

    assert scenario.outcome.output.startswith("0 engine mutants and 0 Python mutants")


def test_mutants_that_cant_be_listed_are_reported(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    Path("sandcastle/node_modules").unlink()
    scenario.write({"sandcastle/stock.ts": engine_mutants(4)})
    scenario.commit()

    scenario.run(main, ["HEAD^"])

    assert scenario.outcome.code == 2
    assert scenario.outcome.output.startswith("The mutants could not be listed: StrykerJS failed")
    assert not scenario.outcome.output.endswith("\n\n")


def test_an_origin_that_names_no_repo_gets_the_hub_budget(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(10)}, origin="shop")

    assert outcome == Outcome(
        0,
        "0 engine mutants and 10 Python mutants, "
        "budget 135 engine or 135 Python mutants: within the budget\n",
    )
