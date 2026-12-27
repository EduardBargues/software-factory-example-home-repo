import pytest

from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


def test_when_the_tests_already_fail(scenario: Scenario) -> None:
    given.python_tests_that_already_fail(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_with_the_test_output(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_there_is_no_base_commit(scenario: Scenario) -> None:
    given.no_base_commit(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_for_lack_of_a_base_commit(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_mutmut_fails(scenario: Scenario) -> None:
    given.mutmut_fails(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_with_the_error_from_mutmut(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_engine_tests_already_fail(scenario: Scenario) -> None:
    given.engine_tests_that_already_fail(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_with_the_engine_test_output(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_engine_packages_are_not_installed(scenario: Scenario) -> None:
    given.an_engine_change_without_its_packages(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_with_the_error_from_stryker(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_the_base_commit_is_unknown(scenario: Scenario) -> None:
    given.a_merged_line_no_test_checks(scenario)
    result = when.the_changes_since_a_commit_are_graded(scenario, "no-such-commit")
    then.it_failed_for_lack_of_a_base_commit(result)
    then.the_working_tree_was_unchanged(scenario)
