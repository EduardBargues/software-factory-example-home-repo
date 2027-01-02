from pathlib import Path

import pytest

from checks.python.grading_budget.interface import (
    PrSize,
    budget_of,
    main,
    pr_size,
    whole_file_size,
)
from tests.shop_mutants import a_shop_on_a_branch, engine_mutants, python_mutants
from tests.workdir import Outcome, Scenario

GRILL_BOT = "https://github.com/EduardBargues/software-factory-example-grill-bot.git"
SEEN_FROM_ELSEWHERE = "0 engine mutants and 10 Python mutants, budget 135 engine or 5000"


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
        GRILL_BOT,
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


def a_grill_bot_change_seen_from_elsewhere(scenario: Scenario) -> Path:
    a_shop_on_a_branch(scenario)
    scenario.git("remote", "set-url", "origin", GRILL_BOT)
    scenario.write({"src/shop/stock.py": python_mutants(10)})
    scenario.commit()
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    return repo


def test_the_budget_is_the_named_repos(scenario: Scenario) -> None:
    repo = a_grill_bot_change_seen_from_elsewhere(scenario)

    assert budget_of(repo).python == 5000


def test_the_whole_file_size_uses_the_named_repos_budget(scenario: Scenario) -> None:
    repo = a_grill_bot_change_seen_from_elsewhere(scenario)
    size = whole_file_size(repo, "HEAD^", [])

    assert isinstance(size, PrSize)
    assert size.message.startswith(SEEN_FROM_ELSEWHERE)


def test_the_pr_size_uses_the_named_repos_budget(scenario: Scenario) -> None:
    repo = a_grill_bot_change_seen_from_elsewhere(scenario)
    size = pr_size(repo, "HEAD^")

    assert isinstance(size, PrSize)
    assert size.message.startswith(SEEN_FROM_ELSEWHERE)


def test_the_help_names_the_check_and_its_argument(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COLUMNS", "80")
    with pytest.raises(SystemExit):
        main(["--help"])

    assert capsys.readouterr().out == (
        "usage: grading-budget [-h] base\n\n"
        "Count a PR's mutants and fail when they are over the grading budget.\n\n"
        "positional arguments:\n"
        "  base        the commit the PR is compared with\n\n"
        "options:\n"
        "  -h, --help  show this help message and exit\n"
    )
