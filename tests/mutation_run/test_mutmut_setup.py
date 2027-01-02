import subprocess
import sys
from pathlib import Path

from checks.python.mutation_run.interface import mutation_run
from tests.mutation_run.dsl import PYPROJECT, given, then, when
from tests.workdir import Scenario


def test_the_named_packages_are_mutated_whatever_else_the_repo_holds(scenario: Scenario) -> None:
    given.a_shop(scenario, test="assert total(100) == 105")
    scenario.write({"lib/notes.txt": "kept apart\n"})
    scenario.commit()
    result = when.the_whole_repo_is_graded(scenario)
    then.it_caught(result, mutants=2)


def test_the_whole_repo_is_copied_for_the_tests(scenario: Scenario) -> None:
    test = (
        "from shop.price import total\n\n\n"
        "def test_price(rate: int) -> None:\n    assert total(100) == 100 + rate\n"
    )
    given.a_shop(scenario, test="pass")
    scenario.write(
        {
            "conftest.py": "import pytest\n\n\n@pytest.fixture\ndef rate() -> int:\n    return 5\n",
            "tests/test_price.py": test,
        }
    )
    scenario.commit()
    result = when.the_whole_repo_is_graded(scenario)
    then.it_caught(result, mutants=2)


def test_a_repo_without_the_coverage_plugin_is_graded(scenario: Scenario) -> None:
    settings = PYPROJECT.replace('"--cov=shop"', '"-p no:pytest_cov"')
    given.a_shop(scenario, test="assert total(100) == 105", settings=settings)
    result = when.the_whole_repo_is_graded(scenario)
    then.it_caught(result, mutants=2)


def test_a_repo_whose_python_lacks_mutmut_is_graded(scenario: Scenario) -> None:
    given.a_shop(scenario, test="assert total(100) == 105")
    subprocess.run([sys.executable, "-m", "venv", "--without-pip", ".venv"], check=True)
    result = mutation_run(Path.cwd(), "all")
    then.it_caught(result, mutants=2)
