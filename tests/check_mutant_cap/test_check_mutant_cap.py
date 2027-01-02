import json
import sys
from pathlib import Path

import pytest

from checks.python.check_mutant_cap.interface import main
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
GRILL_BOT = "https://github.com/EduardBargues/software-factory-example-grill-bot.git"


def python_mutants(count: int) -> str:
    pairs = "".join(
        f"def price_{n}(p):\n    return p + {n}\n\n" for n in range(count // MUTANTS_PER_FUNCTION)
    )
    return pairs + ("def tax():\n    return 21\n\n" if count % MUTANTS_PER_FUNCTION else "")


def engine_mutants(count: int) -> str:
    pairs = "".join(
        f"export function price{n}(p: number): number {{\n  return p + {n};\n}}\n"
        for n in range(count // MUTANTS_PER_FUNCTION)
    )
    return pairs + ("export const taxed = true;\n" if count % 2 else "")


def checked(
    scenario: Scenario, files: dict[str, str], origin: str | None = None, *, listable: bool = True
) -> Outcome:
    scenario.write(
        {
            ".gitignore": "node_modules\n",
            "pyproject.toml": PYPROJECT,
            "sandcastle/package.json": '{"type": "module"}\n',
            "sandcastle/coverage-floor.json": json.dumps(ENGINE_SETTINGS),
            "src/shop/__init__.py": "",
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    if listable:
        Path("sandcastle/node_modules").symlink_to(ENGINE_PACKAGES)
    if origin:
        scenario.git("remote", "set-url", "origin", origin)
    scenario.write(files)
    scenario.run(main, list(files))
    return scenario.outcome


@pytest.mark.parametrize(
    "files",
    [
        {"sandcastle/stock.ts": engine_mutants(135), "src/shop/stock.py": python_mutants(135)},
        {"sandcastle/stock.ts": engine_mutants(134), "sandcastle/price.ts": engine_mutants(134)},
    ],
)
def test_code_files_under_the_cap_pass(scenario: Scenario, files: dict[str, str]) -> None:
    assert checked(scenario, files) == Outcome(0, "")


def test_an_engine_file_over_the_cap_fails_naming_it_its_count_and_the_cap(
    scenario: Scenario,
) -> None:
    outcome = checked(
        scenario,
        {"sandcastle/stock.ts": engine_mutants(137), "sandcastle/price.ts": engine_mutants(20)},
    )

    assert outcome == Outcome(
        1, "sandcastle/stock.ts: 137 engine mutants, cap 135: split it along a seam\n"
    )


def test_a_python_file_over_the_cap_fails_naming_it_its_count_and_the_cap(
    scenario: Scenario,
) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(136)})

    assert outcome == Outcome(
        1, "src/shop/stock.py: 136 Python mutants, cap 135: split it along a seam\n"
    )


def test_each_file_over_the_cap_is_named(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {"src/shop/stock.py": python_mutants(140), "src/shop/price.py": python_mutants(138)},
    )

    assert outcome == Outcome(
        1,
        "src/shop/price.py: 138 Python mutants, cap 135: split it along a seam\n"
        "src/shop/stock.py: 140 Python mutants, cap 135: split it along a seam\n",
    )


def test_each_repo_has_its_own_cap(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(5002)}, origin=GRILL_BOT)

    assert outcome == Outcome(
        1, "src/shop/stock.py: 5002 Python mutants, cap 5000: split it along a seam\n"
    )


def test_files_coverage_leaves_out_are_not_counted(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {
            "src/shop/cli.py": python_mutants(300),
            "tests/test_stock.py": python_mutants(300),
            "sandcastle/cli.ts": engine_mutants(300),
            "sandcastle/tests/stock.test.ts": engine_mutants(300),
            "README.md": "shop\n",
        },
    )

    assert outcome == Outcome(0, "")


def test_mutants_that_cant_be_listed_fail_the_brake(scenario: Scenario) -> None:
    outcome = checked(scenario, {"sandcastle/stock.ts": engine_mutants(4)}, listable=False)

    assert outcome.code == 2
    assert outcome.output.startswith("The mutants could not be listed: StrykerJS failed")
    assert not outcome.output.endswith("\n\n")


def test_python_mutants_that_cant_be_listed_fail_the_brake(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": "def price(:\n"})

    assert outcome.code == 2
    assert outcome.output.startswith("The mutants could not be listed: mutmut failed")
    assert not outcome.output.endswith("\n\n")
