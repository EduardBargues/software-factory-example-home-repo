import subprocess
from os import environ, pathsep
from pathlib import Path
from typing import Protocol, cast

import pytest

from tests.covered_code.dsl import (
    ENGINE_PRICE,
    ENGINE_TEST,
    PYTHON_TEST,
    a_shop_on_a_branch,
    an_engine_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

CHECKED = "assert.equal(total(100), 105)"
PACKAGE = "sandcastle/node_modules/fee"
TILL = 'export class Till {\n  "ring,up"(price: number): number {\n    return price + 5;\n  }\n}\n'


def engine_test(imports: str, body: str) -> str:
    return (
        'import assert from "node:assert/strict";\nimport { test } from "node:test";\n'
        f"{imports}\n"
        f'test("price", async () => {{\n  {body};\n}});\n'
    )


def touched(scenario: Scenario) -> None:
    change(scenario, {str(ENGINE_TEST): ENGINE_TEST.read_text() + "\n"})


class Run(Protocol):
    def __call__(self, command: list[str], **settings: object) -> object: ...


def node_never_ends(scenario: Scenario) -> None:
    run = cast("Run", subprocess.run)

    def hanging(command: list[str], **settings: object) -> object:
        if command[0] == "node" and settings.get("timeout"):
            raise subprocess.TimeoutExpired(command, 0)
        return run(command, **settings)

    scenario.monkeypatch.setattr(subprocess, "run", hanging)


def test_an_engine_run_that_never_ends_is_stopped_and_covers_nothing(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, CHECKED)
    touched(scenario)
    node_never_ends(scenario)

    assert covered(scenario) == []


def a_node_that_writes_no_report(scenario: Scenario) -> None:
    node = scenario.tmp_path / "bin" / "node"
    node.parent.mkdir()
    node.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")
    node.chmod(0o755)
    scenario.monkeypatch.setenv("PATH", f"{node.parent}{pathsep}{environ['PATH']}")


def test_an_engine_run_that_writes_no_report_covers_nothing(scenario: Scenario) -> None:
    an_engine_on_a_branch(scenario, CHECKED)
    touched(scenario)
    a_node_that_writes_no_report(scenario)

    assert covered(scenario) == []


def test_an_engine_test_loads_the_packages_the_engine_installed(scenario: Scenario) -> None:
    test = engine_test('import "fee";\nimport { total } from "./price.ts";', CHECKED)
    an_engine_on_a_branch(scenario, CHECKED, {str(ENGINE_TEST): test})
    scenario.write(
        {
            f"{PACKAGE}/package.json": '{"name": "fee", "type": "module", "main": "index.js"}\n',
            f"{PACKAGE}/index.js": "export const fee = 5;\n",
        }
    )
    touched(scenario)

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_engine_code_a_test_imports_only_while_running_is_covered(scenario: Scenario) -> None:
    body = 'const { total } = await import("./price.ts");\n  ' + CHECKED
    an_engine_on_a_branch(scenario, CHECKED, {str(ENGINE_TEST): engine_test("", body)})
    touched(scenario)

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_a_method_whose_name_holds_a_comma_is_read_from_the_report(scenario: Scenario) -> None:
    test = engine_test(
        'import { Till } from "./price.ts";', 'assert.equal(new Till()["ring,up"](100), 105)'
    )
    an_engine_on_a_branch(scenario, CHECKED, {str(ENGINE_PRICE): TILL, str(ENGINE_TEST): test})
    touched(scenario)

    assert covered(scenario) == [str(ENGINE_PRICE)]


def test_an_engine_file_whose_name_holds_a_colon_is_read_from_the_report(
    scenario: Scenario,
) -> None:
    till = "sandcastle/till:price.ts"
    test = engine_test(
        'import { Till } from "./till:price.ts";', 'assert.equal(new Till()["ring,up"](100), 105)'
    )
    an_engine_on_a_branch(scenario, CHECKED, {till: TILL, str(ENGINE_TEST): test})
    touched(scenario)

    assert covered(scenario) == [till]


def test_the_runs_print_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    scenario = Scenario(tmp_path, monkeypatch, capfd)
    a_shop_on_a_branch(scenario, "assert total(100) == 105")
    change(scenario, {str(PYTHON_TEST): PYTHON_TEST.read_text().replace("== 105", ">= 0")})
    covered(scenario)

    assert capfd.readouterr() == ("", "")
