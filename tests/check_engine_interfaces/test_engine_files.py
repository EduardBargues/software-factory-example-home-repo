from pathlib import Path

from tests.check_engine_interfaces.dsl import given, then, when
from tests.workdir import Scenario


def test_files_outside_the_engine_are_not_checked(scenario: Scenario) -> None:
    given.an_engine(scenario, files={})
    scenario.write({"README.md": "hi\n", "site/app.ts": 'import { x } from "../a.ts";\n'})
    scenario.git("add", "-A")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_a_tracked_file_deleted_from_the_working_tree_is_not_checked(scenario: Scenario) -> None:
    given.an_engine(scenario, files={})
    Path("sandcastle/poll.ts").unlink()
    when.the_check_runs(scenario)
    then.it_passed(scenario)
