import os
import subprocess
from pathlib import Path


def git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False)


def default_branch() -> str | None:
    candidates = []
    if pr_base := os.environ.get("GITHUB_BASE_REF"):
        candidates.append(f"origin/{pr_base}")
    if origin_head := git(
        "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"
    ).stdout.strip():
        candidates.append(origin_head)
    candidates += ["origin/main", "origin/master"]
    for ref in candidates:
        if git("rev-parse", "--verify", "-q", f"{ref}^{{commit}}").returncode == 0:
            return ref
    return None


def merge_base() -> str:
    if branch := default_branch():
        found = git("merge-base", "HEAD", branch)
        if found.returncode == 0 and found.stdout.strip():
            return found.stdout.strip()
    return "HEAD"


def text_at(ref: str, path: Path) -> str | None:
    shown = git("show", f"{ref}:./{path.as_posix()}")
    return shown.stdout if shown.returncode == 0 else None
