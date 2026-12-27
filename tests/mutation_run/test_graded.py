import pytest

from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_a_changed_line_has_no_test_that_checks_it(scenario: Scenario) -> None:
    given.a_changed_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_every_mutant_is_caught(scenario: Scenario) -> None:
    given.a_changed_line_every_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_no_test_runs_the_changed_line(scenario: Scenario) -> None:
    given.a_changed_line_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_line_as_a_survivor(result)
    then.it_marked_the_survivor_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_only_unchanged_code_is_weakly_tested(scenario: Scenario) -> None:
    given.a_changed_line_every_test_checks(scenario)
    given.an_unchanged_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.it_left_out_the_unchanged_line(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_the_change_is_not_committed_yet(scenario: Scenario) -> None:
    given.an_uncommitted_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_uncommitted_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_the_whole_repo_is_asked_for(scenario: Scenario) -> None:
    given.an_unchanged_line_no_test_checks(scenario)
    result = when.the_whole_repo_is_graded(scenario)
    then.it_listed_the_unchanged_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)
