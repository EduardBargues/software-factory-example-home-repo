from tests.covered_code.dsl import (
    ENGINE_CHECKED,
    ENGINE_PRICE,
    ENGINE_TEST,
    an_engine_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

HELPER = "sandcastle/tests/dsl.ts"


def test_a_changed_engine_test_covers_the_engine_code_it_called(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, ENGINE_CHECKED)
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text().replace("105", "105, 'x'")})

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_a_deleted_engine_test_covers_the_engine_code_it_called_before(
    scenario: Scenario,
) -> None:
    an_engine_on_a_branch(scenario, ENGINE_CHECKED)
    scenario.git("rm", "-q", str(ENGINE_TEST))
    scenario.commit()

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_a_changed_engine_helper_covers_what_the_tests_above_it_called(
    scenario: Scenario,
) -> None:
    an_engine_on_a_branch(scenario, ENGINE_CHECKED, {HELPER: "export const rounds = 1;\n"})
    change(scenario, {HELPER: "export const rounds = 2;\n"})

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_engine_code_a_test_only_imports_is_left_out(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, "assert.ok(total)")
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text().replace("ok", "notEqual")})

    assert covered(scenario) == []


def test_a_changed_engine_helper_runs_only_the_nearest_tests(scenario: Scenario) -> None:
    helper = "sandcastle/tests/shop/fakes/clock.ts"
    files = {
        helper: "export const now = 1;\n",
        "sandcastle/tests/shop/price.test.ts": calling("total", "../../price.ts"),
        "sandcastle/tests/other/fee.test.ts": calling("fee", "../../fee.ts"),
        "sandcastle/fee.ts": "export const fee = (): number => 5;\n",
    }
    an_engine_on_a_branch(scenario, ENGINE_CHECKED, files)
    change(scenario, {helper: "export const now = 2;\n"})

    assert covered(scenario) == [str(ENGINE_PRICE)]


def calling(function: str, module: str) -> str:
    return (
        f'import {{ test }} from "node:test";\nimport {{ {function} }} from "{module}";\n\n'
        f'test("{function}", () => {{\n  {function}(1);\n}});\n'
    )
