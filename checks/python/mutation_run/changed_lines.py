import shutil
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from os import environ
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git
from checks.python.mutation_run.broken_copy import Lines
from checks.python.mutation_run.moved_lines import CODE, FILE, HUNK, line_diff, moved_lines


def earlier_paths(repo: Path, base: str) -> dict[str, str]:
    with _index_with_untracked_files(repo) as env:
        return _paths(repo, base, env, moved="RMT")


def changed_lines(repo: Path, base: str) -> Lines:
    with _index_with_untracked_files(repo) as env:
        changed: Lines = {file: [] for file in _paths(repo, base, env, moved="R")}
        changed |= _edited(repo, base, env)
    return {file: lines for file, lines in changed.items() if (repo / file).is_file()}


@contextmanager
def _index_with_untracked_files(repo: Path) -> Iterator[Mapping[str, str]]:
    index = git("rev-parse", "--path-format=absolute", "--git-path", "index", cwd=repo)
    names = git("ls-files", "-z", "--others", "--exclude-standard", "--", *CODE, cwd=repo).stdout
    with TemporaryDirectory(prefix="mutation-run-index-") as scratch:
        env = {**environ, "GIT_INDEX_FILE": str(Path(scratch) / "index")}
        shutil.copy2(index.stdout.strip(), env["GIT_INDEX_FILE"])
        if untracked := names.split("\0")[:-1]:
            git("--literal-pathspecs", "add", "-N", "--", *untracked, cwd=repo, env=env)
        yield env


def _paths(repo: Path, base: str, env: Mapping[str, str], *, moved: str) -> dict[str, str]:
    listed = git(
        *("diff", "--name-status", "-z", "--find-renames", "--relative", "--no-ext-diff"),
        *(f"--diff-filter={moved}", base, "--", *CODE),
        cwd=repo,
        env=env,
    ).stdout
    fields = iter(listed.split("\0")[:-1])
    paths: dict[str, str] = {}
    for status in fields:
        earlier = next(fields)
        paths[next(fields) if status.startswith("R") else earlier] = earlier
    return paths


def _edited(repo: Path, base: str, env: Mapping[str, str]) -> Lines:
    moved = moved_lines(repo, base, env)
    diff = line_diff(repo, base, env, "--find-renames", "--no-color")
    changed: Lines = {}
    lines: list[int] = []
    unedited: set[int] = set()
    for text in diff.split("\n"):
        if file := FILE.match(text):
            lines = changed.setdefault(file[1], [])
            unedited = moved.get(file[1], set())
        elif hunk := HUNK.match(text):
            start = int(hunk[1])
            lines.extend(n for n in range(start, start + int(hunk[2] or 1)) if n not in unedited)
    return changed
