import json
import subprocess
import sys
from pathlib import Path

from checks.python.grade_tests.interface import main
from tests.workdir import Scenario

PRICE = Path("src/shop/price.py")
TOTAL = "def total(price: int) -> int:\n    return price + 5\n"
TAXED = TOTAL.replace("5", "21")
REFUND = "def refund(price: int) -> int:\n    return price - 21\n"
SETTINGS = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]

[tool.pytest.ini_options]
addopts = "--cov=shop"

[tool.coverage.report]
fail_under = 90
"""


def shop_with(scenario: Scenario, test: str, settings: str = SETTINGS) -> None:
    scenario.write(
        {
            ".gitignore": ".coverage\n.pytest_cache/\n__pycache__/\n",
            "pyproject.toml": settings,
            "src/shop/__init__.py": "",
            str(PRICE): TOTAL,
            "tests/__init__.py": "",
            "tests/test_price.py": (
                f"from shop.price import total\n\n\ndef test_price() -> None:\n    {test}\n"
            ),
        }
    )
    scenario.monkeypatch.setenv("PYTHONPATH", "src")
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()


def change(scenario: Scenario, files: dict[str, str]) -> str:
    scenario.write(files)
    scenario.commit()
    return scenario.git("rev-parse", "HEAD").strip()


def graded(scenario: Scenario, *args: str) -> dict[str, object]:
    assert main(list(args)) == 0
    grading = json.loads(scenario.capsys.readouterr().out)
    assert isinstance(grading, dict)
    return grading


def test_a_gap_on_a_changed_line_is_listed(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100")
    commit = change(scenario, {str(PRICE): TAXED})

    grading = graded(scenario)

    gaps = grading.pop("gaps")
    assert grading == {"result": "graded", "commit": commit, "caught": 1, "coverage": 100.0}
    assert isinstance(gaps, list)
    assert [(gap["file"], gap["line"], gap["reached"]) for gap in gaps] == [(str(PRICE), 2, True)]
    assert "+    return price + 22" in gaps[0]["diff"]


def test_the_coverage_is_of_the_changed_lines_only(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND}"})

    grading = graded(scenario)

    assert grading["coverage"] == 50.0
    gaps = grading["gaps"]
    assert isinstance(gaps, list)
    assert {(gap["line"], gap["reached"]) for gap in gaps} == {(6, False)}


def test_the_coverage_leaves_out_moved_lines(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND}"})
    change(scenario, {str(PRICE): TAXED, "src/shop/stock.py": REFUND})

    assert graded(scenario, "HEAD^")["coverage"] == 100.0


def test_the_coverage_counts_an_edited_line_of_moved_code(scenario: Scenario) -> None:
    fee = (
        "def fee(price: int, rate: int) -> int:\n    kept = price * rate\n    return kept // 100\n"
    )
    shop_with(scenario, "assert total(100) > 100")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{fee}"})
    change(scenario, {str(PRICE): TAXED, "src/shop/stock.py": fee.replace("100", "1000")})

    assert graded(scenario, "HEAD^")["coverage"] == 50.0


def test_the_coverage_is_compared_with_the_base_that_is_named(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND}"})
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND.replace('21', '22')}"})

    assert graded(scenario)["coverage"] == 50.0
    assert graded(scenario, "HEAD^")["coverage"] == 0.0


def test_only_the_grading_is_printed(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100")
    change(scenario, {str(PRICE): TAXED})

    command = "from checks.python.grade_tests.interface import main; main([])"
    done = subprocess.run([sys.executable, "-c", command], capture_output=True, check=True)

    assert json.loads(done.stdout)["result"] == "graded"
    assert done.stderr == b""


def test_a_repo_that_does_not_measure_coverage_is_still_graded(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100", SETTINGS.replace("--cov=shop", ""))
    change(scenario, {str(PRICE): TAXED})

    grading = graded(scenario)

    assert (grading["result"], grading["coverage"]) == ("graded", None)


def test_a_change_without_code_has_nothing_to_grade(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    commit = change(scenario, {"README.md": "A shop.\n"})

    assert graded(scenario) == {
        "result": "nothing-to-grade",
        "commit": commit,
        "reason": "no changed code that coverage counts",
    }


def test_a_grading_that_fails_is_skipped_with_its_reason(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) == 105")
    commit = change(scenario, {str(PRICE): TAXED})

    assert main([]) == 0

    printed = scenario.capsys.readouterr()
    assert json.loads(printed.out) == {
        "result": "skipped",
        "commit": commit,
        "reason": "the tests already fail",
    }
    assert "assert 121 == 105" in printed.err


def test_the_changes_are_compared_with_the_base_that_is_named(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100")
    change(scenario, {str(PRICE): TAXED})
    change(scenario, {"README.md": "A shop.\n"})

    assert graded(scenario)["result"] == "graded"
    assert graded(scenario, "HEAD^")["result"] == "nothing-to-grade"


def test_a_repo_without_commits_is_refused(scenario: Scenario) -> None:
    assert main([]) == 1
    printed = scenario.capsys.readouterr()
    assert printed.out == ""
    assert "no commit to grade" in printed.err
