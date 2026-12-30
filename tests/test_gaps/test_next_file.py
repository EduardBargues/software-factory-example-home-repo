import json
from pathlib import Path

from checks.python.test_gaps.interface import main
from tests.mutation_run.dsl import ENGINE_REFUND, ENGINE_STOCK, PYPROJECT, REFUND, STOCK, given
from tests.workdir import Scenario

GRADED = Path("graded.json")


def picked(scenario: Scenario) -> str:
    scenario.run(main, [str(GRADED)])
    assert scenario.outcome.code == 0, scenario.outcome.output
    return scenario.outcome.output


def an_engine_and_a_shop(scenario: Scenario) -> None:
    scenario.write({str(STOCK): REFUND, str(ENGINE_STOCK): ENGINE_REFUND})
    given.an_unchanged_engine_line_no_test_checks(scenario)


def test_files_never_graded_go_first_and_each_run_picks_another(scenario: Scenario) -> None:
    an_engine_and_a_shop(scenario)

    runs = [picked(scenario) for _ in range(4)]

    assert runs == [
        "sandcastle/price.ts\n",
        "sandcastle/stock.ts\n",
        "src/shop/__init__.py\n",
        "src/shop/price.py\n",
    ]


def test_the_file_graded_longest_ago_goes_next(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.write({str(STOCK): REFUND, "src/shop/__init__.py": ""})
    scenario.commit()
    GRADED.write_text(
        json.dumps(
            {
                "src/shop/__init__.py": "2026-12-03T07:00:00+00:00",
                "src/shop/price.py": "2026-12-01T07:00:00+00:00",
                "src/shop/stock.py": "2026-12-02T07:00:00+00:00",
                "src/shop/gone.py": "2026-11-01T07:00:00+00:00",
            }
        ),
        encoding="utf-8",
    )

    assert [picked(scenario) for _ in range(3)] == [
        "src/shop/price.py\n",
        "src/shop/stock.py\n",
        "src/shop/__init__.py\n",
    ]


def test_code_coverage_leaves_out_is_never_picked(scenario: Scenario) -> None:
    given.a_shop(
        scenario,
        settings=f'{PYPROJECT}\n[tool.coverage.run]\nomit = ["src/shop/__init__.py"]\n',
        test="total(100)",
    )

    assert {picked(scenario) for _ in range(3)} == {"src/shop/price.py\n"}


def test_a_repo_with_no_code_to_grade_picks_nothing(scenario: Scenario) -> None:
    given.a_shop(
        scenario, settings=f'{PYPROJECT}\n[tool.coverage.run]\nomit = ["src/*"]\n', test="1"
    )

    assert picked(scenario) == ""
    assert not GRADED.exists()


def test_a_file_deleted_from_the_working_tree_is_never_picked(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    Path("src/shop/__init__.py").unlink()

    assert {picked(scenario) for _ in range(2)} == {"src/shop/price.py\n"}
