from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


def test_when_a_changed_line_has_no_test_that_checks_it(scenario: Scenario) -> None:
    given.a_changed_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_every_mutant_is_caught(scenario: Scenario) -> None:
    given.a_changed_line_every_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_no_test_runs_the_changed_line(scenario: Scenario) -> None:
    given.a_changed_line_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_added_function_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_no_test_runs_the_changed_file(scenario: Scenario) -> None:
    given.a_changed_file_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_line_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_only_unchanged_code_is_weakly_tested(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_change_is_not_committed_yet(scenario: Scenario) -> None:
    given.an_uncommitted_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_file_is_not_tracked_yet(scenario: Scenario) -> None:
    given.an_untracked_file_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_untracked_line_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_whole_repo_is_asked_for(scenario: Scenario) -> None:
    given.an_unchanged_line_no_test_checks(scenario)
    result = when.the_whole_repo_is_graded(scenario)
    then.it_listed_the_unchanged_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_repo_has_its_own_python(scenario: Scenario) -> None:
    given.a_changed_line_every_test_checks(scenario)
    given.the_repo_has_its_own_python(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.it_used_the_python_of_the_repo(scenario)
    then.the_working_tree_was_unchanged(scenario)


def test_when_a_changed_engine_line_has_no_test_that_checks_it(scenario: Scenario) -> None:
    given.a_changed_engine_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_engine_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_every_engine_mutant_is_caught(scenario: Scenario) -> None:
    given.a_changed_engine_line_every_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_no_test_runs_the_changed_engine_line(scenario: Scenario) -> None:
    given.a_changed_engine_line_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_engine_line_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_only_unchanged_engine_code_is_weakly_tested(scenario: Scenario) -> None:
    given.a_changed_engine_line_beside_an_unchanged_one_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_engine_change_is_not_committed_yet(scenario: Scenario) -> None:
    given.an_uncommitted_engine_line_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_engine_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_engine_line_has_an_emoji(scenario: Scenario) -> None:
    given.a_changed_engine_line_with_an_emoji_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_engine_line_with_an_emoji_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_whole_repo_has_an_engine(scenario: Scenario) -> None:
    given.an_unchanged_engine_line_no_test_checks(scenario)
    result = when.the_whole_repo_is_graded(scenario)
    then.it_listed_the_unchanged_engine_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_no_test_runs_an_added_engine_function(scenario: Scenario) -> None:
    given.an_added_engine_function_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_added_engine_function_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_an_unchanged_engine_line_sits_between_changed_ones(scenario: Scenario) -> None:
    given.two_changed_engine_lines_around_one_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_engine_file_is_not_tracked_yet(scenario: Scenario) -> None:
    given.an_untracked_engine_file_no_test_runs(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_untracked_engine_file_as_run_by_no_test(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_an_engine_mutant_stops_the_test_file_from_loading(scenario: Scenario) -> None:
    given.a_changed_engine_constant_checked_when_it_loads(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_caught(result, mutants=1)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_line_is_inside_an_engine_condition(scenario: Scenario) -> None:
    given.a_changed_line_inside_an_engine_condition_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_changed_engine_condition_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changed_engine_line_starts_a_longer_expression(scenario: Scenario) -> None:
    given.a_changed_engine_line_that_starts_a_longer_expression_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_only_the_changed_engine_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_the_changes_since_a_commit_are_graded(scenario: Scenario) -> None:
    given.a_merged_line_no_test_checks(scenario)
    result = when.the_changes_since_a_commit_are_graded(scenario, "HEAD^")
    then.it_listed_the_changed_line_as_a_survivor(result)
    then.the_working_tree_was_unchanged(scenario)


def test_when_a_few_lines_of_an_engine_file_change(scenario: Scenario) -> None:
    given.a_changed_engine_line_beside_an_unchanged_one_that_leaves_a_trace_when_broken(scenario)
    result = when.the_changes_are_graded(scenario)
    then.every_mutant_was_caught(result)
    then.no_mutant_of_an_unchanged_line_ran(scenario)
    then.the_working_tree_was_unchanged(scenario)
