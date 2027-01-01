from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path

from checks.python.mutation_run.broken_copy import Lines, Stopped
from checks.python.mutation_run.engine_code import engine_code
from checks.python.mutation_run.mutmut_copy import python_mutants_by_file
from checks.python.mutation_run.repo_settings import repo_settings
from checks.python.mutation_run.run_results import Failed
from checks.python.mutation_run.stryker_copy import engine_mutants_by_file, engine_packages
from checks.python.repo_python import python_of


@dataclass(frozen=True)
class FileMutants:
    engine: dict[str, int]
    python: dict[str, int]


def count_file_mutants(repo: Path, files: Collection[str]) -> FileMutants | Failed:
    settings = repo_settings(repo)
    engine = _every_line(repo, [file for file in engine_code(repo) if file in files])
    python = _every_line(repo, [file for file in files if settings.counts(file)])
    engine_counts = engine_mutants_by_file(repo, engine_packages(repo), engine) if engine else {}
    if isinstance(engine_counts, Stopped):
        return Failed(f"{engine_counts.tool} failed", engine_counts.output)
    python_counts = (
        python_mutants_by_file(repo, python_of(repo), settings, python) if python else {}
    )
    if isinstance(python_counts, Stopped):
        return Failed(f"{python_counts.tool} failed", python_counts.output)
    return FileMutants(engine=engine_counts, python=python_counts)


def _every_line(repo: Path, files: list[str]) -> Lines:
    return {
        file: list(range(1, len((repo / file).read_bytes().splitlines()) + 1))
        for file in files
        if (repo / file).is_file()
    }
