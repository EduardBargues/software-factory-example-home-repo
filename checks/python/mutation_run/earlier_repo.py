from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git


@contextmanager
def earlier_repo(repo: Path, base: str) -> Iterator[Path]:
    objects = git("rev-parse", "--path-format=absolute", "--git-path", "objects", cwd=repo)
    below_root = git("rev-parse", "--show-prefix", cwd=repo)
    with TemporaryDirectory(prefix="mutation-run-earlier-") as scratch:
        root = Path(scratch).resolve()
        git("init", "-q", cwd=root)
        (root / ".git/objects/info/alternates").write_text(objects.stdout, encoding="utf-8")
        git("read-tree", "-u", "--reset", base, cwd=root)
        yield root / below_root.stdout.strip()
