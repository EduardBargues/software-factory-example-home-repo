from tests.check_brake_settings.dsl import given, then, when
from tests.workdir import Scenario

METADATA_ONLY = '[project]\nname = "child"\n'


def test_when_the_pyproject_has_no_tool_settings(scenario: Scenario) -> None:
    given.a_repo_with(scenario, METADATA_ONLY)
    given.the_agent_will_write(scenario, METADATA_ONLY.replace("child", "shop"))
    when.the_check_runs(scenario)
    then.it_passed(scenario)
