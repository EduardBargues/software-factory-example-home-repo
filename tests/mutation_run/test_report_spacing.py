from tests.mutation_run.dsl import REFUND, STOCK, given, when
from tests.workdir import Scenario


def test_a_failed_run_ends_its_report_with_the_failure_output(scenario: Scenario) -> None:
    given.python_tests_that_already_fail(scenario)
    when.the_command_runs(scenario, "--touched-files")
    assert not scenario.outcome.output.endswith("\n\n")


def test_the_earlier_failure_is_set_off_by_one_blank_line(scenario: Scenario) -> None:
    scenario.write({str(STOCK): REFUND})
    given.a_changed_line_every_test_checks(scenario)
    STOCK.write_text(REFUND.replace("21", "22"), encoding="utf-8")
    when.the_command_runs(scenario, "--touched-files")
    assert "\n\n\n" not in scenario.outcome.output
