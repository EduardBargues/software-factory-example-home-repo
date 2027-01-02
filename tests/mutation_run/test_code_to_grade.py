from pathlib import Path

from checks.python.mutation_run.interface import code_to_grade
from tests.mutation_run.dsl import STOCK, TOTAL, given
from tests.workdir import Scenario


def test_the_code_to_grade_holds_new_files_but_not_ignored_ones(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.write({str(STOCK): TOTAL, "src/shop/draft.py": TOTAL, ".gitignore": "draft.py\n"})

    assert code_to_grade(Path.cwd()) == [
        "src/shop/__init__.py",
        "src/shop/price.py",
        "src/shop/stock.py",
    ]
