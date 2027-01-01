from tests.covered_code.dsl import (
    ENGINE_PRICE,
    ENGINE_TEST,
    an_engine_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

CHECKED = "assert.equal(total(100), 105)"
HELPER = "sandcastle/tests/dsl.ts"


def test_a_changed_engine_test_covers_the_engine_code_it_called(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, CHECKED)
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text().replace("105", "105, 'x'")})

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_a_deleted_engine_test_covers_the_engine_code_it_called_before(
    scenario: Scenario,
) -> None:
    an_engine_on_a_branch(scenario, CHECKED)
    scenario.git("rm", "-q", str(ENGINE_TEST))
    scenario.commit()

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_a_changed_engine_helper_covers_what_the_tests_above_it_called(
    scenario: Scenario,
) -> None:
    an_engine_on_a_branch(scenario, CHECKED, {HELPER: "export const rounds = 1;\n"})
    change(scenario, {HELPER: "export const rounds = 2;\n"})

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_engine_code_a_test_only_imports_is_left_out(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, "assert.ok(total)")
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text().replace("ok", "notEqual")})

    assert covered(scenario) == []
