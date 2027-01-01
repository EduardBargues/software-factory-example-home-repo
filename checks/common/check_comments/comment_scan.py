from pathlib import Path

from checks.common.check_comments.comment_detection import comments_in
from checks.common.check_comments.directives import Comment, DetectionError
from checks.common.git_base import git


def tracked_files() -> list[str]:
    listed = git("ls-files", "-z").stdout.split("\0")
    return [path for path in listed if path and Path(path).is_file()]


def scan() -> dict[str, list[Comment]]:
    found: dict[str, list[Comment]] = {}
    for path in tracked_files():
        try:
            comments = comments_in(Path(path))
        except DetectionError as error:
            raise DetectionError(f"{path}: {error}") from error
        if comments:
            found[path] = comments
    return found


def listing(path: str, found: list[Comment], fresh: set[int]) -> list[str]:
    lines = []
    for comment in found:
        marker = "NEW " if comment.line in fresh else "    "
        lines.append(f"    {marker}{path}:{comment.line}  {comment.text}")
    return lines
