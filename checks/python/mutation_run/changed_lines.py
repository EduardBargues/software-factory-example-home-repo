import re
import shutil
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from os import environ
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git
from checks.python.mutation_run.broken_copy import Lines

CODE = ("*.py", "*.ts")
FILE = re.compile(r"^\+\+\+ b/(.+?)\t?$")
HUNK = re.compile(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@")
COLOR = re.compile(r"\x1b\[[0-9;]*m")
MOVED_COLOR = "blue"
MOVED_ESCAPE = "\x1b[34m"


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
    moved = _moved(repo, base, env)
    diff = _diff(repo, base, env, "--find-renames", "--no-color")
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


def _moved(repo: Path, base: str, env: Mapping[str, str]) -> dict[str, set[int]]:
    diff = _diff(
        repo,
        base,
        env,
        *("--no-renames", "--color=always", "--color-moved=blocks"),
        *("--color-moved-ws=ignore-all-space", "--ws-error-highlight=none"),
        colors=("-c", "color.diff.new=green", "-c", f"color.diff.newMoved={MOVED_COLOR}"),
    )
    moved: dict[str, set[int]] = {}
    lines: set[int] = set()
    line = end = 0
    for colored in diff.split("\n"):
        text = COLOR.sub("", colored)
        if line < end:
            if text.startswith("+"):
                if colored.startswith(MOVED_ESCAPE):
                    lines.add(line)
                line += 1
        elif file := FILE.match(text):
            lines = moved.setdefault(file[1], set())
        elif hunk := HUNK.match(text):
            line = int(hunk[1])
            end = line + int(hunk[2] or 1)
    return moved


def _diff(
    repo: Path, base: str, env: Mapping[str, str], *flags: str, colors: tuple[str, ...] = ()
) -> str:
    return git(
        *("-c", "core.quotePath=false", *colors, "diff", "--unified=0", "--relative"),
        *("--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", *flags),
        *(base, "--", *CODE),
        cwd=repo,
        env=env,
    ).stdout
