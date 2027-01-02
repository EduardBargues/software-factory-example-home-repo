import re

from checks.common.git_base import git

HUNK = re.compile(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@")


def renames(base: str) -> dict[str, str]:
    fields = iter(git("diff", "--cached", "-M", "--name-status", "-z", base).stdout.split("\0"))
    moved: dict[str, str] = {}
    for status in fields:
        if status.startswith("R"):
            source = next(fields)
            moved[next(fields)] = source
        elif status:
            next(fields)
    return moved


def added_lines(base: str, path: str) -> set[int]:
    lines: set[int] = set()
    for line in git("diff", "--cached", "-U0", base, "--", path).stdout.splitlines():
        if hunk := HUNK.match(line):
            start = int(hunk[1])
            lines.update(range(start, start + int(hunk[2] or "1")))
    return lines
