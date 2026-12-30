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
MOVED = "\x1b[34m"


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
    diff = git(
        *(
            "-c",
            "core.quotePath=false",
            "-c",
            "color.diff.new=green",
            "-c",
            "color.diff.newMoved=blue",
        ),
        *("diff", "--unified=0", "--find-renames", "--relative", "--no-ext-diff"),
        *("--color=always", "--color-moved=blocks", "--color-moved-ws=ignore-all-space"),
        *("--ws-error-highlight=none", "--src-prefix=a/", "--dst-prefix=b/"),
        *(base, "--", *CODE),
        cwd=repo,
        env=env,
    )
    changed: Lines = {}
    lines: list[int] = []
    line = end = 0
    for colored in diff.stdout.split("\n"):
        text = COLOR.sub("", colored)
        if line < end:
            if text.startswith("+"):
                if not colored.startswith(MOVED):
                    lines.append(line)
                line += 1
        elif file := FILE.match(text):
            lines = changed.setdefault(file[1], [])
        elif hunk := HUNK.match(text):
            line = int(hunk[1])
            end = line + int(hunk[2] or 1)
    return changed
