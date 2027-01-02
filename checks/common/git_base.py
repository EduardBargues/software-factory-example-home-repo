import os
import subprocess
from collections.abc import Mapping
from pathlib import Path


def git(
    *args: str, cwd: Path | None = None, env: Mapping[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        capture_output=True,
        text=True,
        check=False,  # pragma: no mutate
        cwd=cwd,
        env=env,
    )


def default_branch(cwd: Path | None = None) -> str | None:
    candidates = []
    if pr_base := os.environ.get("GITHUB_BASE_REF"):
        candidates.append(f"origin/{pr_base}")
    if origin_head := git("symbolic-ref", "refs/remotes/origin/HEAD", cwd=cwd).stdout.strip():
        candidates.append(origin_head)
    candidates += ["origin/main", "origin/master"]
    return next((ref for ref in candidates if known_commit(ref, cwd)), None)


def known_commit(ref: str, cwd: Path | None = None) -> str | None:
    found = git(
        "rev-parse",
        "--verify",
        "--end-of-options",  # pragma: no mutate
        f"{ref}^{{commit}}",
        cwd=cwd,
    )
    return found.stdout.strip() if found.returncode == 0 else None


def known_merge_base(cwd: Path | None = None) -> str | None:
    if branch := default_branch(cwd):
        found = git("merge-base", "HEAD", branch, cwd=cwd)
        if found.returncode == 0:
            return found.stdout.strip()
    return None


def merge_base() -> str:
    return known_merge_base() or "HEAD"


def text_at(ref: str, path: Path) -> str | None:
    shown = git("show", f"{ref}:./{path.as_posix()}")
    return shown.stdout if shown.returncode == 0 else None
