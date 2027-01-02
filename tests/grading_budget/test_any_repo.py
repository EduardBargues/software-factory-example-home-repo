from pathlib import Path

import pytest

from checks.python.grading_budget.interface import (
    PrSize,
    budget_of,
    main,
    pr_size,
    whole_file_size,
)
from tests.shop_mutants import a_shop_on_a_branch, python_mutants
from tests.workdir import Scenario

GRILL_BOT = "https://github.com/EduardBargues/software-factory-example-grill-bot.git"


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
    assert size.message.startswith(
        "0 engine mutants and 10 Python mutants, budget 135 engine or 5000"
    )


def test_the_pr_size_uses_the_named_repos_budget(scenario: Scenario) -> None:
    repo = a_grill_bot_change_seen_from_elsewhere(scenario)
    size = pr_size(repo, "HEAD^")

    assert isinstance(size, PrSize)
    assert size.message.startswith(
        "0 engine mutants and 10 Python mutants, budget 135 engine or 5000"
    )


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
