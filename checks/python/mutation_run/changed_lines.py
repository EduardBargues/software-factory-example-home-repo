import re
from pathlib import Path

from checks.common.git_base import git
from checks.python.mutation_run.broken_copy import Lines

CODE = ("*.py", "*.ts")
FILE = re.compile(r"^\+\+\+ b/(.+?)\t?$")
HUNK = re.compile(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@")


def changed_lines(repo: Path, base: str) -> Lines:
    return _edited(repo, base) | _untracked(repo)


def earlier_paths(repo: Path, base: str) -> dict[str, str]:
    listed = git(
        *("diff", "--name-status", "-z", "--find-renames", "--relative", "--no-ext-diff"),
        *(base, "--", *CODE),
        cwd=repo,
    ).stdout
    fields = iter(listed.split("\0")[:-1])
    paths: dict[str, str] = {}
    for status in fields:
        earlier = next(fields)
        if status.startswith("R"):
            paths[next(fields)] = earlier
        elif status != "A":
            paths[earlier] = earlier
    return paths


def _edited(repo: Path, base: str) -> Lines:
    diff = git(
        *("-c", "core.quotePath=false", "diff", "--unified=0", "--find-renames", "--relative"),
        *("--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/"),
        *(base, "--", *CODE),
        cwd=repo,
    )
    changed: Lines = {}
    lines: list[int] = []
    for text in diff.stdout.split("\n"):
        if file := FILE.match(text):
            lines = changed.setdefault(file[1], [])
        elif hunk := HUNK.match(text):
            start = int(hunk[1])
            lines.extend(range(start, start + int(hunk[2] or 1)))
    return changed


def _untracked(repo: Path) -> Lines:
    names = git("ls-files", "-z", "--others", "--exclude-standard", "--", *CODE, cwd=repo).stdout
    return {
        name: list(range(1, len((repo / name).read_bytes().splitlines()) + 1))
        for name in names.split("\0")
        if name and (repo / name).is_file()
    }
