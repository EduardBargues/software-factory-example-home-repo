import json
import os
import subprocess
from pathlib import Path

import pytest

HUB = Path(__file__).resolve().parents[2]
SCRIPT = HUB / ".github/actions/grade-tests/install.sh"
EARLIER = json.dumps({"result": "nothing-to-grade", "commit": "abc", "reason": "no code"})


def installed(tmp_path: Path, *, sync: int, npm: int, earlier: str = "") -> tuple[str, str]:
    repo = tmp_path / "repo"
    fakes = tmp_path / "bin"
    asked = tmp_path / "asked"
    (repo / "sandcastle").mkdir(parents=True)
    fakes.mkdir()
    (repo / "uv.lock").touch()
    (repo / "sandcastle/package-lock.json").touch()
    for name, code in (("uv", sync), ("npm", npm)):
        command = fakes / name
        command.write_text(f'#!/bin/sh\necho "{name} $*" >> "{asked}"\nexit {code}\n')
        command.chmod(0o755)
    grading = tmp_path / "test-grading.json"
    grading.write_text(earlier, encoding="utf-8")
    subprocess.run(
        [str(SCRIPT)],
        cwd=repo,
        check=True,
        env={
            "PATH": f"{fakes}{os.pathsep}{os.environ['PATH']}",
            "COMMIT": "abc",
            "GRADING": str(grading),
        },
    )
    commands = asked.read_text(encoding="utf-8") if asked.exists() else ""
    return grading.read_text(encoding="utf-8"), commands


def test_the_repo_packages_are_installed(tmp_path: Path) -> None:
    assert installed(tmp_path, sync=0, npm=0) == (
        "",
        "uv sync --locked\nnpm ci --prefix sandcastle\n",
    )


@pytest.mark.parametrize(("sync", "npm"), [(1, 0), (0, 1)])
def test_packages_that_cant_be_installed_skip_the_grading(
    tmp_path: Path, sync: int, npm: int
) -> None:
    grading, _ = installed(tmp_path, sync=sync, npm=npm)

    assert json.loads(grading) == {
        "result": "skipped",
        "commit": "abc",
        "reason": "the repo's packages could not be installed",
    }


def test_an_earlier_grading_needs_no_packages(tmp_path: Path) -> None:
    assert installed(tmp_path, sync=1, npm=1, earlier=EARLIER) == (EARLIER, "")
