import subprocess
from pathlib import Path

from tests.covered_code.dsl import (
    PRICE,
    PYPROJECT,
    PYTHON_TEST,
    a_shop_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

CHECKED = "assert total(1) == 6"
PLUGIN = "def coverage_init(reg: object, options: object) -> None:\n    pass\n"


def touch_the_python_test(scenario: Scenario) -> None:
    change(scenario, {str(PYTHON_TEST): PYTHON_TEST.read_text() + "\n"})


def test_a_coverage_plugin_of_the_repo_is_found(scenario: Scenario) -> None:
    a_shop_on_a_branch(
        scenario,
        CHECKED,
        {
            "pyproject.toml": f'{PYPROJECT}\n[tool.coverage.run]\nplugins = ["shop.plugin"]\n',
            "src/shop/plugin.py": PLUGIN,
        },
    )
    touch_the_python_test(scenario)

    assert covered(scenario) == [str(PRICE)]


def test_a_python_run_that_never_ends_is_stopped_and_covers_nothing(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED)
    touch_the_python_test(scenario)
    run = subprocess.run

    def hanging(command: list[str], **settings: object) -> object:
        if "pytest" in command and settings.get("timeout") is not None:
            raise subprocess.TimeoutExpired(command, 0)
        return run(command, **settings)  # type: ignore[call-overload]

    scenario.monkeypatch.setattr(subprocess, "run", hanging)

    assert covered(scenario) == []


def test_a_python_run_that_writes_no_report_covers_nothing(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario, CHECKED)
    touch_the_python_test(scenario)
    python = Path(".venv/bin/python")
    python.parent.mkdir(parents=True)
    python.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")
    python.chmod(0o755)

    assert covered(scenario) == []
