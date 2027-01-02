from checks.python.mutation_run.interface import Failed
from tests.mutation_run.dsl import given, when
from tests.workdir import Scenario


def test_the_engine_test_output_has_no_colours(scenario: Scenario) -> None:
    given.engine_tests_that_already_fail(scenario)
    result = when.the_changes_are_graded(scenario)
    assert isinstance(result, Failed), result
    assert "There were failed tests in the initial test run" in result.output
    assert "\x1b[" not in result.output
