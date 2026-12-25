import re
from pathlib import Path

from checks.common.git_base import git

ENGINE = Path("sandcastle")
DSL_FILE = re.compile(r"(^|[/-])dsl\.ts$")
SUPPORT_FILE = re.compile(r"(^|[/-])(dsl|fake)\.ts$")
TEST_CODE = re.compile(r"(^|/)tests/|\.test\.ts$|(^|[/-])(dsl|fake)\.ts$")
TEST_FILE = re.compile(r"\.test\.ts$")


def engine_files() -> list[str]:
    listed = git("ls-files", "-z", "--", str(ENGINE)).stdout.split("\0")
    return [
        Path(path).relative_to(ENGINE).as_posix()
        for path in listed
        if path and Path(path).is_file()
    ]
