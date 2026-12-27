from pathlib import Path

from checks.python.mutation_run.interface import Failed, Graded, NothingToGrade, mutation_run
from tests.workdir import Scenario

Result = Graded | NothingToGrade | Failed


class _Given:
    def a_changed_line_no_test_checks(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def a_changed_line_every_test_checks(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def a_changed_line_no_test_runs(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def an_unchanged_line_no_test_checks(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def an_uncommitted_line_no_test_checks(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def no_python_change(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def a_change_nothing_can_break(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def a_change_in_a_file_left_out_of_coverage(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def tests_that_already_fail(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def no_base_commit(self, scenario: Scenario) -> None:
        raise NotImplementedError

    def mutmut_fails(self, scenario: Scenario) -> None:
        raise NotImplementedError


class _When:
    def the_changes_are_graded(self, scenario: Scenario) -> Result:
        return mutation_run(Path.cwd(), "changes")

    def the_whole_repo_is_graded(self, scenario: Scenario) -> Result:
        return mutation_run(Path.cwd(), "all")


class _Then:
    def it_listed_the_changed_line_as_a_survivor(self, result: Result) -> None:
        raise NotImplementedError

    def it_listed_the_uncommitted_line_as_a_survivor(self, result: Result) -> None:
        raise NotImplementedError

    def it_listed_the_unchanged_line_as_a_survivor(self, result: Result) -> None:
        raise NotImplementedError

    def it_marked_the_survivor_as_run_by_no_test(self, result: Result) -> None:
        raise NotImplementedError

    def it_left_out_the_unchanged_line(self, result: Result) -> None:
        raise NotImplementedError

    def every_mutant_was_caught(self, result: Result) -> None:
        raise NotImplementedError

    def there_was_nothing_to_grade(self, result: Result) -> None:
        raise NotImplementedError

    def it_failed_with_the_test_output(self, result: Result) -> None:
        raise NotImplementedError

    def it_failed_for_lack_of_a_base_commit(self, result: Result) -> None:
        raise NotImplementedError

    def it_failed_with_the_error_from_mutmut(self, result: Result) -> None:
        raise NotImplementedError

    def the_working_tree_was_unchanged(self, scenario: Scenario) -> None:
        raise NotImplementedError


given = _Given()
when = _When()
then = _Then()
