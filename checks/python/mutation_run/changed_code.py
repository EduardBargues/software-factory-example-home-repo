from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path

from checks.common.git_base import git
from checks.python.mutation_run.broken_copy import Lines
from checks.python.mutation_run.changed_lines import changed_lines
from checks.python.mutation_run.engine_code import engine_code
from checks.python.mutation_run.repo_settings import repo_settings


@dataclass(frozen=True)
class ChangedCode:
    python: Lines
    engine: Lines


def code_to_grade(repo: Path) -> list[str]:
    settings = repo_settings(repo)
    listed = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", cwd=repo).stdout
    python = [
        file for file in listed.split("\0") if settings.counts(file) and (repo / file).is_file()
    ]
    return sorted([*python, *engine_code(repo)])


def changed_code(repo: Path, base: str, whole: Collection[str] = ()) -> ChangedCode:
    settings = repo_settings(repo)
    named = {file: list[int]() for file in whole if (repo / file).is_file()}
    changed = {**named, **changed_lines(repo, base)}
    return ChangedCode(
        python={file: changed[file] for file in changed if settings.counts(file)},
        engine={file: changed[file] for file in engine_code(repo) if file in changed},
    )


def every_line(repo: Path, lines: Lines) -> Lines:
    return {file: _numbered(repo / file) for file in lines}


def _numbered(path: Path) -> list[int]:
    return [number for number, _ in enumerate(path.read_bytes().splitlines(), 1)]


def only_changed(lines: Lines) -> Lines:
    return {file: changed for file, changed in lines.items() if changed}
