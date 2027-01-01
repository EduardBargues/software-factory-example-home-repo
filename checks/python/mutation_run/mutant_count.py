from collections.abc import Collection
from pathlib import Path

from checks.common.git_base import known_commit
from checks.python.mutation_run.broken_copy import Stopped
from checks.python.mutation_run.changed_code import changed_code, every_line, only_changed
from checks.python.mutation_run.mutmut_copy import count_python_mutants
from checks.python.mutation_run.repo_settings import repo_settings
from checks.python.mutation_run.run_results import Failed, MutantCount, failed
from checks.python.mutation_run.stryker_copy import count_engine_mutants, engine_packages
from checks.python.repo_python import python_of


def count_mutants(repo: Path, base: str) -> MutantCount | Failed:
    return _count_mutants(repo, base, None)


def count_whole_file_mutants(repo: Path, base: str, also: Collection[str]) -> MutantCount | Failed:
    return _count_mutants(repo, base, also)


def _count_mutants(repo: Path, base: str, whole: Collection[str] | None) -> MutantCount | Failed:
    known = known_commit(base, repo)
    if known is None:
        return Failed("no base commit to compare the changes with", "")
    changed = changed_code(repo, known, whole or ())
    if whole is None:
        engine, python = only_changed(changed.engine), only_changed(changed.python)
    else:
        engine, python = every_line(repo, changed.engine), every_line(repo, changed.python)
    engine_count = count_engine_mutants(repo, engine_packages(repo), engine) if engine else 0
    if isinstance(engine_count, Stopped):
        return failed(engine_count)
    python_count = (
        count_python_mutants(repo, python_of(repo), repo_settings(repo), python) if python else 0
    )
    if isinstance(python_count, Stopped):
        return failed(python_count)
    return MutantCount(engine=engine_count, python=python_count)
