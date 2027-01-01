from tests.test_scores.dsl import given, then, when
from tests.workdir import Scenario


def test_when_a_merged_change_is_scored(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    printed = when.the_tests_are_scored(scenario)
    then.the_scores_were(printed, ["coverage=75"])


def test_when_the_tests_fail(scenario: Scenario) -> None:
    given.a_merged_change_that_breaks_a_test(scenario)
    printed = when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        printed,
        [],
        saying=["coverage is blank: the tests already fail", "assert 121 == 105"],
        code=1,
    )


def test_when_coverage_is_below_the_floor(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    given.coverage_is_below_the_floor(scenario)
    printed = when.the_tests_are_scored(scenario)
    then.the_scores_were(printed, ["coverage=75"])


def test_when_the_repo_does_not_measure_coverage(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    given.coverage_is_not_measured(scenario)
    printed = when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        printed, [], saying=["coverage is blank: the repo doesn't measure it"], code=1
    )


def test_no_mutation_score_is_given(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    printed = when.the_tests_are_scored(scenario)
    assert "mutation" not in printed.scores + printed.reasons
