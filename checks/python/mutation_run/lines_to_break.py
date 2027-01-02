from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path

from checks.common.git_base import known_commit, known_merge_base
from checks.python.mutation_run.broken_copy import Lines, Scope
from checks.python.mutation_run.changed_code import changed_code, only_changed
from checks.python.mutation_run.engine_code import engine_code
from checks.python.mutation_run.repo_settings import RepoSettings
from checks.python.mutation_run.run_results import Failed, NothingToGrade


@dataclass(frozen=True)
class LinesToBreak:
    python: Lines | None
    engine: Lines
    scope: Scope
    base: str | None


def lines_to_break(
    repo: Path,
    settings: RepoSettings,
    scope: Scope | Path,
    base: str | None,
    whole: Collection[str] | None,
) -> LinesToBreak | NothingToGrade | Failed:
    python_lines: Lines | None = None  # pragma: no mutate
    engine_lines: Lines = {file: [] for file in engine_code(repo)}
    if isinstance(scope, Path):
        file = scope.as_posix()
        python_lines = {file: []} if settings.counts(file) else {}
        engine_lines = {file: []} if file in engine_lines else {}
        if not python_lines and not engine_lines:
            return NothingToGrade("coverage doesn't count this file")
        scope = "all"
    elif scope != "all":
        base = known_merge_base(repo) if base is None else known_commit(base, repo)
        if base is None:
            return Failed("no base commit to compare the changes with", "")
        changed = changed_code(repo, base, whole or ())
        python_lines, engine_lines = changed.python, changed.engine
        if scope == "changes":
            python_lines, engine_lines = only_changed(python_lines), only_changed(engine_lines)
        if not python_lines and not engine_lines:
            return NothingToGrade("no changed code that coverage counts")
    return LinesToBreak(python_lines, engine_lines, scope, base)
