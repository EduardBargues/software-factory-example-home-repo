import pytest

from checks.python.check_brake_settings.interface import main
from tests.check_brake_settings.dsl import given, then, when
from tests.workdir import Scenario

FLOOR = "tool.coverage.report.fail_under"


def test_when_the_coverage_floor_is_raised_to_the_top(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80", "fail_under = 100")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_coverage_floor_is_rewritten_without_raising_it(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80", "fail_under = 80.0")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, FLOOR)


def test_when_a_first_coverage_floor_is_below_one_percent(scenario: Scenario) -> None:
    given.a_repo_with(scenario, "[tool.coverage.report]\n")
    given.the_agent_will_write(scenario, "[tool.coverage.report]\nfail_under = 0.5\n")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_a_missing_argument_is_refused_naming_the_check(
    capsys: pytest.CaptureFixture[str],
) -> None:
    with pytest.raises(SystemExit):
        main(["repo", "base"])

    assert "check-brake-settings: error: the following arguments are required: head" in (
        capsys.readouterr().err
    )
