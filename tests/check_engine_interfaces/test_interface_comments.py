from tests.check_engine_interfaces.dsl import given, then, when
from tests.workdir import Scenario


def test_a_comment_in_an_interface_file_is_not_logic(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        files={"interface.ts": '/* the engine */\nexport { run } from "./poll.ts"; // run\n'},
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)
