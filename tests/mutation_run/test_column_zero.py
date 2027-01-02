from tests.mutation_run.column_zero_dsl import given, then
from tests.mutation_run.dsl import when
from tests.workdir import Scenario


def test_when_the_changed_engine_line_starts_at_column_zero(scenario: Scenario) -> None:
    given.a_changed_engine_line_at_column_zero_no_test_checks(scenario)
    result = when.the_changes_are_graded(scenario)
    then.it_listed_the_engine_line_at_column_zero_as_a_survivor(result)
