import re
from collections.abc import Mapping
from pathlib import Path

from checks.common.git_base import git

CODE = ("*.py", "*.ts")
FILE = re.compile(r"^\+\+\+ b/(.+?)\t?$")
HUNK = re.compile(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@")
COLOR = re.compile(r"\x1b\[[0-9;]*m")
MOVED_COLOR = "blue"
MOVED_ESCAPE = "\x1b[34m"


def moved_lines(repo: Path, base: str, env: Mapping[str, str]) -> dict[str, set[int]]:
    diff = line_diff(
        repo,
        base,
        env,
        *("--no-renames", "--color=always", "--color-moved=blocks"),
        *("--color-moved-ws=ignore-all-space", "--ws-error-highlight=none"),
        colors=("-c", "color.diff.new=green", "-c", f"color.diff.newMoved={MOVED_COLOR}"),
    )
    moved: dict[str, set[int]] = {}
    lines: set[int] = set()  # pragma: no mutate
    line = end = 0  # pragma: no mutate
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


def line_diff(
    repo: Path, base: str, env: Mapping[str, str], *flags: str, colors: tuple[str, ...] = ()
) -> str:
    return git(
        "-c",
        "core.quotePath=false",  # pragma: no mutate
        *colors,
        *("diff", "--unified=0", "--relative"),
        *("--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", *flags),
        *(base, "--", *CODE),
        cwd=repo,
        env=env,
    ).stdout
