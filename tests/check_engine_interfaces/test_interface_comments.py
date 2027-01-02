from tests.check_engine_interfaces.dsl import given, then, when
from tests.workdir import Scenario


def test_a_comment_in_an_interface_file_is_not_logic(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        files={"interface.ts": '/* the engine */\nexport { run } from "./poll.ts"; // run\n'},
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_a_string_after_a_from_that_is_no_import_is_not_an_import(scenario: Scenario) -> None:
    given.an_engine(
        scenario, files={"local.ts": 'const items = Array.from\n"./use-cases/retro/retro.ts";\n'}
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)
