import re
from pathlib import Path

from checks.common.git_base import git

CODE = ("*.py", "*.ts")
FILE = re.compile(r"^\+\+\+ b/(.+?)\t?$")
HUNK = re.compile(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@")


def changed_lines(repo: Path, base: str) -> dict[str, list[int]]:
    return _edited(repo, base) | _untracked(repo)


def _edited(repo: Path, base: str) -> dict[str, list[int]]:
    diff = git(
        *("-c", "core.quotePath=false", "diff", "--unified=0", "--find-renames", "--relative"),
        *("--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/"),
        *(base, "--", *CODE),
        cwd=repo,
    )
    changed: dict[str, list[int]] = {}
    lines: list[int] = []
    for text in diff.stdout.split("\n"):
        if file := FILE.match(text):
            lines = changed.setdefault(file[1], [])
        elif hunk := HUNK.match(text):
            start = int(hunk[1])
            lines.extend(range(start, start + int(hunk[2] or 1)))
    return changed


def _untracked(repo: Path) -> dict[str, list[int]]:
    names = git("ls-files", "-z", "--others", "--exclude-standard", "--", *CODE, cwd=repo).stdout
    return {
        name: list(range(1, len((repo / name).read_bytes().splitlines()) + 1))
        for name in names.split("\0")
        if name and (repo / name).is_file()
    }
