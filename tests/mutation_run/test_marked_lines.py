from tests.mutation_run.dsl import when
from tests.mutation_run.marked_lines_dsl import given, then
from tests.workdir import Scenario


def test_when_a_marked_line_sits_beside_an_unmarked_one(scenario: Scenario) -> None:
    given.a_marked_line_beside_a_changed_one_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_only_the_unmarked_line_as_a_survivor(result)


def test_when_a_marked_engine_line_sits_beside_an_unmarked_one(scenario: Scenario) -> None:
    given.a_marked_engine_line_beside_a_changed_one_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_only_the_unmarked_engine_line_as_a_survivor(result)
