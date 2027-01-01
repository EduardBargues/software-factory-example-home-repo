from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


def test_when_no_code_changed(scenario: Scenario) -> None:
    given.no_code_change(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


NO_CHANGE = "no changed code that coverage counts"
NO_MUTANTS = "nothing in this code can be broken"


def test_when_the_changed_file_is_left_out_of_coverage(scenario: Scenario) -> None:
    given.a_change_in_a_file_left_out_of_coverage(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


def test_when_nothing_in_the_change_can_be_broken(scenario: Scenario) -> None:
    given.a_change_nothing_can_break(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_MUTANTS)
    then.the_working_tree_was_unchanged(scenario)


def test_when_every_file_in_the_repo_is_left_out_of_coverage(scenario: Scenario) -> None:
    given.a_change_in_a_file_left_out_of_coverage(scenario)
    result = when.the_whole_repo_is_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_MUTANTS)
    then.the_working_tree_was_unchanged(scenario)


def test_when_only_an_engine_test_changed(scenario: Scenario) -> None:
    given.a_change_in_an_engine_test(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_engine_file_is_left_out_of_coverage(scenario: Scenario) -> None:
    given.a_change_in_engine_code_left_out_of_coverage(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


def test_when_nothing_in_the_engine_change_can_be_broken(scenario: Scenario) -> None:
    given.an_engine_change_nothing_can_break(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_MUTANTS)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_engine_change_only_deletes_code(scenario: Scenario) -> None:
    given.an_engine_change_that_only_deletes_code(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


def test_when_only_a_python_test_changed(scenario: Scenario) -> None:
    given.a_change_in_a_python_test(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


def test_when_an_untracked_link_points_nowhere(scenario: Scenario) -> None:
    given.an_untracked_link_to_nowhere(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_CHANGE)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_line_is_marked_not_worth_a_test(scenario: Scenario) -> None:
    given.a_changed_line_marked_not_worth_a_test(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_MUTANTS)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_engine_line_is_marked_not_worth_a_test(scenario: Scenario) -> None:
    given.a_changed_engine_line_marked_not_worth_a_test(scenario)
    result = when.the_changes_are_graded(scenario)
    then.there_was_nothing_to_grade(result, because=NO_MUTANTS)
    then.the_working_tree_was_unchanged(scenario)
