import json
import subprocess
from collections import Counter
from os import environ
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

from checks.python.mutation_run.broken_copy import (
    Lines,
    Mutant,
    Scope,
    Stopped,
    copy_working_files,
)
from checks.python.mutation_run.mutmut_setup import configure_mutmut, own_code, own_packages
from checks.python.mutation_run.repo_settings import RepoSettings

DRIVER = Path(__file__).with_name("mutmut_driver.py")
START_DRIVER = (
    "import runpy, sys; sys.path.append(sys.argv.pop(1)); "
    "sys.argv.pop(0); runpy.run_path(sys.argv[0], run_name='__main__')"
)
TESTS_FAILED = ("failed to collect stats", "Failed to run clean test")
NO_TEST_RUNS_A_MUTANT = "could not find any test case for any mutant"
Listing = Literal["list"]


def count_python_mutants(
    repo: Path, python: Path, settings: RepoSettings, lines: Lines
) -> int | Stopped:
    counted = python_mutants_by_file(repo, python, settings, lines)
    return counted if isinstance(counted, Stopped) else sum(counted.values())


def python_mutants_by_file(
    repo: Path, python: Path, settings: RepoSettings, lines: Lines
) -> dict[str, int] | Stopped:
    listed = break_a_python_copy(repo, python, settings, lines, "list")
    return listed if isinstance(listed, Stopped) else dict(Counter(m.file for m in listed))


def break_a_python_copy(
    repo: Path, python: Path, settings: RepoSettings, lines: Lines | None, scope: Scope | Listing
) -> list[Mutant] | Stopped:
    with TemporaryDirectory(prefix="mutation-run-") as scratch:  # pragma: no mutate
        copy = Path(scratch).resolve() / "repo"  # pragma: no mutate
        wanted = copy.with_name("wanted.json")  # pragma: no mutate
        report = copy.with_name("report.json")  # pragma: no mutate
        copy_working_files(repo, copy)
        configure_mutmut(copy, settings, lines)
        wanted.write_bytes(json.dumps(lines).encode())
        run = subprocess.run(
            [
                *(str(python), "-P", "-c", START_DRIVER, own_packages()),
                *(str(DRIVER), str(wanted), scope, str(report)),
            ],
            cwd=copy,
            env={**environ, "PYTHONPATH": own_code(copy, settings)},
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",  # pragma: no mutate
            check=False,  # pragma: no mutate
        )
        if run.returncode != 0 and NO_TEST_RUNS_A_MUTANT not in run.stdout:
            failed = any(message in run.stdout for message in TESTS_FAILED)
            return Stopped("mutmut", run.stdout, by_the_tests=failed)
        return [Mutant(**entry) for entry in json.loads(report.read_bytes())]
