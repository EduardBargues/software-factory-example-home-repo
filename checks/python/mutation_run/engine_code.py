import json
from pathlib import Path

from checks.common.git_base import git
from checks.typescript.engine_files import COVERAGE_FLOOR, ENGINE, RISING_BASELINE, counted_files


def engine_code(repo: Path) -> list[str]:
    settings = (repo / COVERAGE_FLOOR, repo / RISING_BASELINE)
    floor_file = next((file for file in settings if file.is_file()), None)
    if floor_file is None:
        return []
    roots = json.loads(floor_file.read_text(encoding="utf-8"))["composition_roots"]
    listed = git(
        *("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", str(ENGINE)),
        cwd=repo,
    ).stdout
    names = [
        Path(path).relative_to(ENGINE).as_posix()
        for path in listed.split("\0")
        if path and (repo / path).is_file()
    ]
    return [str(ENGINE / name) for name in counted_files(names, roots)]
