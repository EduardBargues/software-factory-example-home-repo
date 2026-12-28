import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from checks.common.git_base import git

Lines = dict[str, list[int]]
Scope = Literal["files", "changes", "all"]

SURVIVED = "survived"
NO_TESTS = "no tests"


@dataclass(frozen=True)
class Mutant:
    file: str
    line: int
    status: str
    diff: str
    new: bool

    @property
    def survived(self) -> bool:
        return self.status in (SURVIVED, NO_TESTS)


@dataclass(frozen=True)
class Stopped:
    tool: str
    output: str
    by_the_tests: bool


def copy_working_files(repo: Path, copy: Path) -> None:
    listed = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", cwd=repo).stdout
    for name in filter(None, listed.split("\0")):
        source = repo / name
        if source.is_symlink() or source.is_file():
            target = copy / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target, follow_symlinks=False)
