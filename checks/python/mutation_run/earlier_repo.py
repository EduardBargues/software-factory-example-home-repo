from collections.abc import Iterator
from contextlib import contextmanager
from os import environ
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git


@contextmanager
def earlier_repo(repo: Path, base: str) -> Iterator[Path]:
    objects = git("rev-parse", "--path-format=absolute", "--git-path", "objects", cwd=repo)
    below_root = git("rev-parse", "--show-prefix", cwd=repo)
    with TemporaryDirectory(prefix="mutation-run-earlier-") as scratch, _outside_any_repo():
        root = Path(scratch).resolve()
        git("init", "-q", cwd=root).check_returncode()
        (root / ".git/objects/info/alternates").write_text(objects.stdout, encoding="utf-8")
        git("read-tree", "-u", "--reset", base, cwd=root).check_returncode()
        yield root / below_root.stdout.strip()


@contextmanager
def _outside_any_repo() -> Iterator[None]:
    names = git("rev-parse", "--local-env-vars").stdout.split()
    removed = {name: environ.pop(name) for name in names if name in environ}
    try:
        yield
    finally:
        environ.update(removed)
