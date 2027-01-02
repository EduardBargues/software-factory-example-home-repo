import pytest

from checks.python.mutation_run.interface import Graded
from tests.mutation_run.dsl import PRICE, REFUND, TOTAL, given, when
from tests.workdir import Scenario


def changed_lines_graded(scenario: Scenario) -> list[int]:
    result = when.the_changes_are_graded(scenario)
    assert isinstance(result, Graded), result
    return sorted({survivor.line for survivor in result.survivors})


def a_refund_added_leaving_behind(scenario: Scenario, branch_left_behind: str) -> None:
    scenario.git("branch", branch_left_behind)
    PRICE.write_text(f"{TOTAL}\n\n{REFUND}", encoding="utf-8")
    scenario.commit()


def a_feature_branch_taxing(scenario: Scenario) -> None:
    scenario.start_feature_branch_in_a_clone()
    given.tax_is_added()
    scenario.commit()


def test_a_pr_is_compared_with_the_branch_it_targets(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    a_refund_added_leaving_behind(scenario, "release")
    a_feature_branch_taxing(scenario)
    scenario.monkeypatch.setenv("GITHUB_BASE_REF", "release")

    assert changed_lines_graded(scenario) == [2, 6]


def test_the_default_branch_is_the_origins(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.git("branch", "-m", "trunk")
    a_refund_added_leaving_behind(scenario, "main")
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

    assert changed_lines_graded(scenario) == [2]


def test_without_an_origin_head_main_is_preferred_over_master(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    a_refund_added_leaving_behind(scenario, "master")
    a_feature_branch_taxing(scenario)
    scenario.git("remote", "set-head", "origin", "-d")

    assert changed_lines_graded(scenario) == [2]
