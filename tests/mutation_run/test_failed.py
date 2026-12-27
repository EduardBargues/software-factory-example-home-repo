import pytest

from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_the_tests_already_fail(scenario: Scenario) -> None:
    given.tests_that_already_fail(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_with_the_test_output(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_there_is_no_base_commit(scenario: Scenario) -> None:
    given.no_base_commit(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_for_lack_of_a_base_commit(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_mutmut_fails(scenario: Scenario) -> None:
    given.mutmut_fails(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_failed_with_the_error_from_mutmut(result)
    then.the_working_tree_was_unchanged(scenario)
