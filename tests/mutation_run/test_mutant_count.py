from checks.python.mutation_run.interface import Failed, MutantCount
from tests.mutation_run.dsl import given, remember_working_tree, then, when
from tests.workdir import Scenario


def test_the_mutants_of_each_language_are_counted(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)

    assert when.the_mutants_are_counted() == MutantCount(engine=1, python=2)


def test_only_the_mutants_of_changed_lines_are_counted(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)

    assert when.the_mutants_are_counted() == MutantCount(engine=0, python=2)


def test_a_change_without_code_counts_no_mutants(scenario: Scenario) -> None:
    given.no_code_change(scenario)

    assert when.the_mutants_are_counted() == MutantCount(engine=0, python=0)


def test_counting_leaves_the_working_tree_as_it_was(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)
    remember_working_tree(scenario)

    when.the_mutants_are_counted()

    then.the_working_tree_was_unchanged(scenario)


def test_engine_mutants_cant_be_counted_without_the_engine_packages(scenario: Scenario) -> None:
    given.an_engine_change_without_its_packages(scenario)

    counted = when.the_mutants_are_counted()

    assert isinstance(counted, Failed)
    assert counted.reason == "StrykerJS failed"


def test_python_mutants_cant_be_counted_when_mutmut_fails(scenario: Scenario) -> None:
    given.a_changed_line_in_a_repo_whose_python_cannot_run(scenario)

    counted = when.the_mutants_are_counted()

    assert isinstance(counted, Failed)
    assert counted.reason == "mutmut failed"
    assert "broken python" in counted.output
