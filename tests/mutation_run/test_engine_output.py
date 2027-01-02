from pathlib import Path

from checks.python.mutation_run.interface import Failed, Graded
from tests.mutation_run.dsl import ENGINE_PRICE, given, when
from tests.workdir import Scenario

READS_THE_REPO = (
    'process.getBuiltinModule("node:fs").readFileSync(new URL("../pyproject.toml", '
    "import.meta.url));\n  total(100)"
)


def test_the_engine_test_output_has_no_colours(scenario: Scenario) -> None:
    given.engine_tests_that_already_fail(scenario)
    result = when.the_changes_are_graded(scenario)
    assert isinstance(result, Failed), result
    assert "There were failed tests in the initial test run" in result.output
    assert "\x1b[" not in result.output


def test_only_engine_test_files_run_as_tests(scenario: Scenario) -> None:
    given.an_engine_on_a_branch(scenario, test="total(100)")
    Path("sandcastle/tests").mkdir()
    Path("sandcastle/tests/helper.ts").write_text(
        'throw new Error("not a test");\n', encoding="utf-8"
    )
    given.tax_is_added(ENGINE_PRICE)
    scenario.commit()

    assert isinstance(when.the_changes_are_graded(scenario), Graded)


def test_engine_tests_can_read_the_repo_around_the_engine(scenario: Scenario) -> None:
    given.an_engine_on_a_branch(scenario, test=READS_THE_REPO)
    given.tax_is_added(ENGINE_PRICE)
    scenario.commit()

    assert isinstance(when.the_changes_are_graded(scenario), Graded)
