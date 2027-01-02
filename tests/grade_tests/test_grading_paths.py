import subprocess
from pathlib import Path

import pytest

from checks.python.grade_tests.interface import GradedTests, grade_tests, main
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
from tests.shop_mutants import a_shop_on_a_branch, engine_mutants
from tests.workdir import Scenario


def test_the_help_names_the_command_and_its_base(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COLUMNS", "80")
    with pytest.raises(SystemExit):
        main(["--help"])

    assert capsys.readouterr().out == (
        "usage: grade-tests [-h] [base]\n\n"
        "Grade the tests of the changed lines and print the grading as JSON.\n\n"
        "positional arguments:\n"
        "  base        the commit to compare with, such as HEAD^\n\n"
        "options:\n"
        "  -h, --help  show this help message and exit\n"
    )


def test_a_repo_with_no_commit_is_refused(scenario: Scenario) -> None:
    scenario.git("init", "-q")

    assert main([]) == 1
    assert scenario.capsys.readouterr().err == "no commit to grade\n"


def test_files_at_the_grading_budget_are_graded_whole(scenario: Scenario) -> None:
    rated = f"{TOTAL}\n\ndef tax() -> int:\n    return 21\n\n\n{priced_functions(66)}"
    shop_with(scenario, "assert total(100) > 100", price=rated)
    change(scenario, {str(PRICE): rated.replace(TOTAL, TAXED)})

    grading = graded(scenario)

    assert grading["files"] == [{"file": str(PRICE), "caught": 1, "total": 135}]


def test_files_over_the_budget_are_graded_on_the_lines_changed_since_the_named_base(
    scenario: Scenario,
) -> None:
    big = priced_functions(70)
    test = "assert total(100) > 100 and __import__('shop.price').price.price_0(1) == 1"
    shop_with(scenario, test, price=f"{TOTAL}\n\n{REFUND}\n\n{big}")
    change(scenario, {str(PRICE): f"{TOTAL}\n\n{REFUND.replace('21', '22')}\n\n{big}"})
    change(scenario, {str(PRICE): f"{TAXED}\n\n{REFUND.replace('21', '22')}\n\n{big}"})

    grading = graded(scenario, "HEAD^")

    gaps = grading["gaps"]
    assert isinstance(gaps, list)
    assert (grading["files"], grading["caught"], [gap["line"] for gap in gaps]) == (None, 1, [2])


def test_a_branch_with_no_base_is_skipped(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100")
    commit = change(scenario, {str(PRICE): TAXED})
    scenario.git("remote", "remove", "origin")

    grading = graded(scenario)

    assert (grading["result"], grading["commit"], grading["reason"]) == (
        "skipped",
        commit,
        "no base commit to compare the changes with",
    )


def test_the_named_repo_is_graded_against_its_own_merge_base(scenario: Scenario) -> None:
    shop_with(scenario, "assert total(100) > 100")
    commit = change(scenario, {str(PRICE): TAXED})
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    subprocess.run(["git", "init", "-q"], check=True)

    grading = grade_tests(repo)

    assert isinstance(grading, GradedTests)
    assert (grading.commit, grading.coverage) == (commit, 100.0)


def test_engine_files_over_the_budget_are_graded_on_their_changed_lines(
    scenario: Scenario,
) -> None:
    taxed = "export const tax = (p: number): number => p + 1;\n"
    checked = (
        'import assert from "node:assert/strict";\nimport { test } from "node:test";\n'
        'import { tax } from "./stock.ts";\n\n'
        'test("tax", () => {\n  assert.equal(tax(1), 2);\n});\n'
    )
    a_shop_on_a_branch(scenario)
    change(
        scenario,
        {"sandcastle/stock.ts": taxed + engine_mutants(140), "sandcastle/stock.test.ts": checked},
    )
    change(
        scenario, {"sandcastle/stock.ts": taxed + engine_mutants(140).replace("p + 0", "p + 100")}
    )

    grading = graded(scenario, "HEAD^")

    gaps = grading["gaps"]
    assert isinstance(gaps, list)
    assert (grading["files"], grading["caught"], {gap["line"] for gap in gaps}) == (None, 0, {3})
