import pytest

from tests.test_scores.dsl import given, then, when
from tests.workdir import Scenario

pytestmark = pytest.mark.xfail(strict=True, raises=NotImplementedError)

ALL_THREE = ["coverage=75", "changed_mutation_score=100.00", "mutation_score=50.00"]


def test_when_a_merged_change_is_scored(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    when.the_tests_are_scored(scenario)
    then.the_scores_were(scenario, ALL_THREE)


def test_when_the_change_has_no_code_to_break(scenario: Scenario) -> None:
    given.a_merged_change_without_code(scenario)
    when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        scenario,
        ["coverage=75", "mutation_score=50.00"],
        saying=["changed_mutation_score is blank: no changed code that coverage counts"],
        code=0,
    )


def test_when_the_tests_fail(scenario: Scenario) -> None:
    given.a_merged_change_that_breaks_a_test(scenario)
    when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        scenario,
        [],
        saying=[
            "coverage is blank: the tests already fail",
            "changed_mutation_score is blank: the tests already fail",
            "mutation_score is blank: the tests already fail",
            "assert 121 == 105",
        ],
        code=1,
    )


def test_when_coverage_is_below_the_floor(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    given.coverage_is_below_the_floor(scenario)
    when.the_tests_are_scored(scenario)
    then.the_scores_were(scenario, ALL_THREE)


def test_when_the_repo_does_not_measure_coverage(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    given.coverage_is_not_measured(scenario)
    when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        scenario,
        ["changed_mutation_score=100.00", "mutation_score=50.00"],
        saying=["coverage is blank: the repo doesn't measure it"],
        code=1,
    )


def test_when_the_commit_before_the_change_is_unknown(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    when.the_tests_are_scored(scenario, since="no-such-commit")
    then.only_these_scores_were_given(
        scenario,
        ["coverage=75", "mutation_score=50.00"],
        saying=["changed_mutation_score is blank: no base commit to compare the changes with"],
        code=1,
    )
