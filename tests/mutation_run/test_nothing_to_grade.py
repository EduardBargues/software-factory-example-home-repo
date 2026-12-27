import pytest

from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_no_python_changed(scenario: Scenario) -> None:
    given.no_python_change(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_nothing_in_the_change_can_be_broken(scenario: Scenario) -> None:
    given.a_change_nothing_can_break(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_the_changed_file_is_left_out_of_coverage(scenario: Scenario) -> None:
    given.a_change_in_a_file_left_out_of_coverage(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result)
    then.the_working_tree_was_unchanged(scenario)
