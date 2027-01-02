import subprocess
from pathlib import Path

from checks.python.grade_tests.interface import GradedTests, grade_tests
from tests.grade_tests.dsl import PRICE, REFUND, TOTAL, change, graded, shop_with
from tests.workdir import Scenario


def test_the_coverage_is_rounded_to_the_hundredth(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    change(scenario, {str(PRICE): f"{TOTAL}\nRATE = 21\n\n\n{REFUND}"})

    assert graded(scenario)["coverage"] == 66.67


def test_the_coverage_is_measured_in_the_named_repo(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND}"})
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)

    grading = grade_tests(repo, "origin/main")

    assert isinstance(grading, GradedTests)
    assert grading.coverage == 50.0


def test_tests_that_run_out_of_time_measure_no_coverage(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND}"})
    run = subprocess.run

    def out_of_time(command: list[str], **options: object) -> object:
        if "pytest" in command and options.get("timeout") is not None:
            raise subprocess.TimeoutExpired(command, 0)
        return run(command, **options)  # type: ignore[call-overload]

    scenario.monkeypatch.setattr(subprocess, "run", out_of_time)

    assert graded(scenario)["coverage"] is None
