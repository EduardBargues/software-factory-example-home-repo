from pathlib import Path

import pytest

from checks.python.mutation_run.interface import Graded
from tests.mutation_run.dsl import PRICE, REFUND, TOTAL, given, when
from tests.workdir import Scenario

TAXED = TOTAL.replace("price + 5", "price + 21")


def changed_lines_graded(scenario: Scenario) -> list[int]:
    result = when.the_changes_are_graded(scenario)
    assert isinstance(result, Graded), result
    return sorted({survivor.line for survivor in result.survivors})


def a_feature_branch_taxing(scenario: Scenario) -> None:
    scenario.start_feature_branch_in_a_clone()
    PRICE.write_text(PRICE.read_text(encoding="utf-8").replace(TOTAL, TAXED), encoding="utf-8")
    scenario.commit()


def test_a_pr_is_compared_with_the_branch_it_targets(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.git("branch", "release")
    PRICE.write_text(f"{TOTAL}\n\n{REFUND}", encoding="utf-8")
    scenario.commit()
    a_feature_branch_taxing(scenario)
    scenario.monkeypatch.setenv("GITHUB_BASE_REF", "release")

    assert changed_lines_graded(scenario) == [2, 6]


@pytest.mark.parametrize("branch", ["trunk", "main", "master"])
def test_the_default_branch_is_the_origins(scenario: Scenario, branch: str) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.git("branch", "-m", branch)
    a_feature_branch_taxing(scenario)

    assert changed_lines_graded(scenario) == [2]


@pytest.mark.parametrize("branch", ["main", "master"])
def test_without_an_origin_head_main_or_master_is_the_default(
    scenario: Scenario, branch: str
) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.git("branch", "-m", branch)
    a_feature_branch_taxing(scenario)
    scenario.git("remote", "set-head", "origin", "-d")
    assert not Path(".git/refs/remotes/origin/HEAD").exists()

    assert changed_lines_graded(scenario) == [2]
