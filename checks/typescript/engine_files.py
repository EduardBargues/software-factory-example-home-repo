import re
from collections.abc import Iterable
from pathlib import Path

from checks.common.git_base import git

ENGINE = Path("sandcastle")
INTERFACE_FILE = "interface.ts"
COVERAGE_FLOOR = ENGINE / "coverage-floor.json"
RISING_BASELINE = ENGINE / "coverage-baseline.json"
DSL_FILE = re.compile(r"(^|[/-])dsl\.ts$")
FAKE_FILE = re.compile(r"^tests/fakes/")
TEST_CODE = re.compile(rf"(^|/)tests/|\.test\.ts$|{DSL_FILE.pattern}")
TEST_FILE = re.compile(r"\.test\.ts$")


def engine_files() -> list[str]:
    listed = git("ls-files", "-z", "--", str(ENGINE)).stdout.split("\0")
    return [
        Path(path).relative_to(ENGINE).as_posix()
        for path in listed
        if path and Path(path).is_file()
    ]


def counted_files(names: Iterable[str], composition_roots: Iterable[str]) -> list[str]:
    roots = set(composition_roots)
    return [
        name
        for name in names
        if name.endswith(".ts") and not TEST_CODE.search(name) and name not in roots
    ]
