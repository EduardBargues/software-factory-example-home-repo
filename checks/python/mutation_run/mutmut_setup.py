import json
from importlib.util import find_spec
from os import environ, pathsep
from pathlib import Path

from checks.python.mutation_run.broken_copy import Lines
from checks.python.mutation_run.repo_settings import RepoSettings


def configure_mutmut(copy: Path, settings: RepoSettings, lines: Lines | None) -> None:
    options = {
        "source_paths": settings.packages,
        "also_copy": sorted(entry.name for entry in copy.iterdir()),
        "only_mutate": sorted(lines or []),
        "do_not_mutate": settings.left_out_of_coverage,
        "pytest_add_cli_args": ["--no-cov"] if settings.measures_coverage else [],
    }
    table = "".join(f"{key} = {json.dumps(value)}\n" for key, value in options.items())
    with (copy / "pyproject.toml").open("ab") as pyproject:
        pyproject.write(f"\n[tool.mutmut]\n{table}".encode())


def own_code(copy: Path, settings: RepoSettings) -> str:
    roots = [str((copy / package).parent) for package in settings.packages]
    return pathsep.join(filter(None, [*dict.fromkeys(roots), environ.get("PYTHONPATH")]))


def own_packages() -> str:
    mutmut = find_spec("mutmut")
    if mutmut is None or mutmut.origin is None:  # pragma: no mutate
        raise ModuleNotFoundError("mutmut")  # pragma: no mutate
    return str(Path(mutmut.origin).parents[1])
