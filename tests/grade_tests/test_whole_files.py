from pathlib import Path

from tests.grade_tests.dsl import (
    PRICE,
    REFUND,
    TAXED,
    TOTAL,
    change,
    graded,
    priced_functions,
    shop_with,
)
from tests.workdir import Scenario

TEST = Path("tests/test_price.py")


def test_a_touched_file_is_graded_whole_and_scored(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100", price=f"{TOTAL}\n\n{REFUND}")
    change(scenario, {str(PRICE): f"{TAXED}\n\n{REFUND}"})

    grading = graded(scenario)

    gaps = grading["gaps"]
    assert isinstance(gaps, list)
    assert [(gap["file"], gap["line"]) for gap in gaps] == [(str(PRICE), 2)]
    assert grading["files"] == [{"file": str(PRICE), "caught": 1, "total": 4}]


def test_a_weakened_test_scores_the_code_it_covered(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    change(scenario, {str(TEST): TEST.read_text(encoding="utf-8").replace("== 105", "> 0")})

    grading = graded(scenario)

    assert (grading["result"], grading["gaps"]) == ("graded", [])
    assert grading["files"] == [{"file": str(PRICE), "caught": 0, "total": 2}]


def test_files_over_the_grading_budget_are_graded_on_their_changed_lines(
    scenario: Scenario,
) -> None:
    shop_with(scenario, "assert total(100) > 100", price=f"{TOTAL}\n\n{priced_functions(130)}")
    change(scenario, {str(PRICE): f"{TAXED}\n\n{priced_functions(130)}"})

    grading = graded(scenario)

    assert grading["files"] is None
    assert grading["caught"] == 1
