import subprocess
from os import environ, pathsep
from typing import Protocol, cast

import pytest

from tests.covered_code.dsl import (
    ENGINE_CHECKED,
    ENGINE_PRICE,
    ENGINE_TEST,
    an_engine_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

AN_HOUR = 60 * 60
IMPORT_ONLY = "--test-skip-pattern=."
PACKAGE = "sandcastle/node_modules/fee"
TILL = 'export class Till {\n  "ring,up"(price: number): number {\n    return price + 5;\n  }\n}\n'


def touch_the_engine_test(scenario: Scenario) -> None:
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text() + "\n"})


class Run(Protocol):
    def __call__(self, command: list[str], **settings: object) -> object: ...


def node_never_ends(scenario: Scenario, import_only: bool) -> None:
    run = cast("Run", subprocess.run)

    def hanging(command: list[str], **settings: object) -> object:
        timeout = settings.get("timeout")
        if (
            command[0] == "node"
            and (IMPORT_ONLY in command) is import_only
            and isinstance(timeout, int | float)
            and timeout <= AN_HOUR
        ):
            raise subprocess.TimeoutExpired(command, 0)
        return run(command, **settings)

    scenario.monkeypatch.setattr(subprocess, "run", hanging)


@pytest.mark.parametrize("import_only", [False, True], ids=["tested", "imported"])
def test_an_engine_run_that_never_ends_is_stopped_and_covers_nothing(
    scenario: Scenario, import_only: bool
) -> None:
    an_engine_on_a_branch(scenario, ENGINE_CHECKED)
    touch_the_engine_test(scenario)
    node_never_ends(scenario, import_only)

    assert covered(scenario) == []


def a_node_that_writes_no_report(scenario: Scenario) -> None:
    node = scenario.tmp_path / "bin" / "node"
    node.parent.mkdir()
    node.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")
    node.chmod(0o755)
    scenario.monkeypatch.setenv("PATH", f"{node.parent}{pathsep}{environ['PATH']}")


def test_an_engine_run_that_writes_no_report_covers_nothing(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, ENGINE_CHECKED)
    touch_the_engine_test(scenario)
    a_node_that_writes_no_report(scenario)

    assert covered(scenario) == []


def test_an_engine_test_loads_the_packages_the_engine_installed(scenario: Scenario) -> None:
    imports = 'import "fee";\nimport { total } from "./price.ts";'
    an_engine_on_a_branch(scenario, ENGINE_CHECKED, imports=imports)
    scenario.write(
        {
            f"{PACKAGE}/package.json": '{"name": "fee", "type": "module", "main": "index.js"}\n',
            f"{PACKAGE}/index.js": "export const fee = 5;\n",
        }
    )
    touch_the_engine_test(scenario)

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_engine_code_a_test_imports_only_while_running_is_covered(scenario: Scenario) -> None:
    body = 'const { total } = await import("./price.ts");\n  ' + ENGINE_CHECKED
    an_engine_on_a_branch(scenario, body, imports="")
    touch_the_engine_test(scenario)

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_a_method_whose_name_holds_a_comma_is_read_from_the_report(scenario: Scenario) -> None:
    an_engine_on_a_branch(
        scenario,
        'assert.equal(new Till()["ring,up"](100), 105)',
        {str(ENGINE_PRICE): TILL},
        imports='import { Till } from "./price.ts";',
    )
    touch_the_engine_test(scenario)

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_an_engine_file_whose_name_holds_a_colon_is_read_from_the_report(
    scenario: Scenario,
) -> None:
    till = "sandcastle/till:price.ts"
    source = "export const total = (price: number): number => price + 5;\n"
    imports = 'import { total } from "./till:price.ts";'
    an_engine_on_a_branch(scenario, ENGINE_CHECKED, {till: source}, imports=imports)
    touch_the_engine_test(scenario)

    assert covered(scenario) == [till]
