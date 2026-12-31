import json
import subprocess
from importlib.util import find_spec
from os import environ, pathsep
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
from checks.python.mutation_run.repo_settings import RepoSettings

DRIVER = Path(__file__).with_name("mutmut_driver.py")
START_DRIVER = (
    "import runpy, sys; sys.path.append(sys.argv.pop(1)); "
    "sys.argv.pop(0); runpy.run_path(sys.argv[0], run_name='__main__')"
)
TESTS_FAILED = ("failed to collect stats", "Failed to run clean test")
NO_TEST_RUNS_A_MUTANT = "could not find any test case for any mutant"


def break_a_python_copy(
    repo: Path, python: Path, settings: RepoSettings, lines: Lines | None, scope: Scope
) -> list[Mutant] | Stopped:
    return _mutmut(repo, python, settings, lines, scope)


def count_python_mutants(
    repo: Path, python: Path, settings: RepoSettings, lines: Lines
) -> int | Stopped:
    listed = _mutmut(repo, python, settings, lines, "list")
    return listed if isinstance(listed, Stopped) else len(listed)


def _mutmut(
    repo: Path,
    python: Path,
    settings: RepoSettings,
    lines: Lines | None,
    scope: Scope | Literal["list"],
) -> list[Mutant] | Stopped:
    with TemporaryDirectory(prefix="mutation-run-") as scratch:
        copy = Path(scratch).resolve() / "repo"
        wanted = copy.with_name("wanted.json")
        report = copy.with_name("report.json")
        copy_working_files(repo, copy)
        _configure_mutmut(copy, settings, lines)
        wanted.write_text(json.dumps(lines), encoding="utf-8")
        run = subprocess.run(
            [
                *(str(python), "-P", "-c", START_DRIVER, _own_packages()),
                *(str(DRIVER), str(wanted), scope, str(report)),
            ],
            cwd=copy,
            env={**environ, "PYTHONPATH": _own_code(copy, settings)},
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",
            check=False,
        )
        if run.returncode != 0 and NO_TEST_RUNS_A_MUTANT not in run.stdout:
            failed = any(message in run.stdout for message in TESTS_FAILED)
            return Stopped("mutmut", run.stdout, by_the_tests=failed)
        return [Mutant(**entry) for entry in json.loads(report.read_text(encoding="utf-8"))]


def _configure_mutmut(copy: Path, settings: RepoSettings, lines: Lines | None) -> None:
    options = {
        "source_paths": settings.packages,
        "also_copy": sorted(entry.name for entry in copy.iterdir()),
        "only_mutate": sorted(lines or []),
        "do_not_mutate": settings.left_out_of_coverage,
        "pytest_add_cli_args": ["--no-cov"] if settings.measures_coverage else [],
    }
    with (copy / "pyproject.toml").open("a", encoding="utf-8") as pyproject:
        pyproject.write("\n[tool.mutmut]\n")
        pyproject.writelines(f"{key} = {json.dumps(value)}\n" for key, value in options.items())


def _own_code(copy: Path, settings: RepoSettings) -> str:
    roots = [str((copy / package).parent) for package in settings.packages]
    return pathsep.join(filter(None, [*dict.fromkeys(roots), environ.get("PYTHONPATH")]))


def _own_packages() -> str:
    mutmut = find_spec("mutmut")
    if mutmut is None or mutmut.origin is None:
        raise ModuleNotFoundError("mutmut")
    return str(Path(mutmut.origin).parents[1])
