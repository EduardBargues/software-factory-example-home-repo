from checks.python.mutation_run.interface import Failed, Graded, MutantCount
from tests.mutation_run.count_dsl import (
    a_changed_line_in_a_repo_whose_python_cannot_run,
    an_engine_change_in_a_repo_whose_python_cannot_run,
    the_mutants_are_counted,
)
from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


def test_the_mutants_of_each_language_are_counted(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)

    assert the_mutants_are_counted(scenario) == MutantCount(engine=1, python=2)


def test_only_the_mutants_of_changed_lines_are_counted(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)

    assert the_mutants_are_counted(scenario) == MutantCount(engine=0, python=2)


def test_a_change_without_code_counts_no_mutants(scenario: Scenario) -> None:
    given.no_code_change(scenario)

    assert the_mutants_are_counted(scenario) == MutantCount(engine=0, python=0)


def test_counting_leaves_the_working_tree_as_it_was(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)
    the_mutants_are_counted(scenario)

    then.the_working_tree_was_unchanged(scenario)


def test_engine_mutants_cant_be_counted_without_the_engine_packages(scenario: Scenario) -> None:
    given.an_engine_change_without_its_packages(scenario)

    counted = the_mutants_are_counted(scenario)

    assert isinstance(counted, Failed)
    assert counted.reason == "StrykerJS failed"


def test_python_mutants_cant_be_counted_when_mutmut_fails(scenario: Scenario) -> None:
    a_changed_line_in_a_repo_whose_python_cannot_run(scenario)

    counted = the_mutants_are_counted(scenario)

    assert isinstance(counted, Failed)
    assert counted.reason == "mutmut failed"
    assert "broken python" in counted.output


def test_mutants_cant_be_counted_against_an_unknown_base(scenario: Scenario) -> None:
    given.a_merged_line_no_test_checks(scenario)

    counted = the_mutants_are_counted(scenario, "no-such-commit")

    assert counted == Failed("no base commit to compare the changes with", "")


def test_the_count_matches_the_mutants_the_grading_runs(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)

    counted = the_mutants_are_counted(scenario)
    graded = when.the_changes_are_graded(scenario)

    assert isinstance(counted, MutantCount)
    assert isinstance(graded, Graded)
    assert counted.engine + counted.python == graded.caught + len(graded.survivors)


def test_counting_runs_no_test(scenario: Scenario) -> None:
    given.python_tests_that_already_fail(scenario)

    assert the_mutants_are_counted(scenario) == MutantCount(engine=0, python=2)


def test_an_engine_change_needs_no_python_to_be_counted(scenario: Scenario) -> None:
    an_engine_change_in_a_repo_whose_python_cannot_run(scenario)

    assert the_mutants_are_counted(scenario) == MutantCount(engine=1, python=0)
