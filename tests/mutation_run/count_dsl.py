from pathlib import Path

from checks.python.mutation_run.interface import Failed, MutantCount, count_mutants
from tests.mutation_run.dsl import given, remember_working_tree
from tests.workdir import Scenario


def a_changed_line_in_a_repo_whose_python_cannot_run(scenario: Scenario) -> None:
    given.a_changed_line_no_test_checks(scenario)
    _python_cannot_run(scenario)


def an_engine_change_in_a_repo_whose_python_cannot_run(scenario: Scenario) -> None:
    given.a_changed_engine_line_no_test_checks(scenario)
    _python_cannot_run(scenario)


def _python_cannot_run(scenario: Scenario) -> None:
    python = Path(".venv/bin/python")
    scenario.write({str(python): "#!/bin/sh\necho broken python\nexit 1\n"})
    python.chmod(0o755)


def the_mutants_are_counted(scenario: Scenario, base: str = "origin/main") -> MutantCount | Failed:
    remember_working_tree(scenario)
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    counted = count_mutants(repo, base)
    scenario.monkeypatch.chdir(repo)
    return counted
