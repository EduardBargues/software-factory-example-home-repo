import json
import os
import subprocess
from pathlib import Path

import pytest

HUB = Path(__file__).resolve().parents[2]
SCRIPT = HUB / ".github/actions/grade-tests/budget.sh"
SPLIT = "244 Python mutants, budget 135, limit 243: split this PR"


def checked(tmp_path: Path, tool: str, earlier: str = "") -> tuple[str, str]:
    fakes = tmp_path / "bin"
    fakes.mkdir()
    uv = fakes / "uv"
    asked = f'[ "$*" = "tool run --from {HUB} grading-budget base1" ] || exit 9'
    uv.write_text(f"#!/bin/sh\n{asked}\n{tool}\n", encoding="utf-8")
    uv.chmod(0o755)
    grading = tmp_path / "test-grading.json"
    grading.write_text(earlier, encoding="utf-8")
    done = subprocess.run(
        [str(SCRIPT)],
        cwd=tmp_path,
        check=True,
        capture_output=True,
        text=True,
        env={
            "PATH": f"{fakes}{os.pathsep}{os.environ['PATH']}",
            "HUB_DIR": str(HUB),
            "COMMIT": "abc",
            "BASE": "base1",
            "GRADING": str(grading),
        },
    )
    return grading.read_text(encoding="utf-8"), done.stdout


def test_a_pr_over_the_budget_is_refused_before_grading(tmp_path: Path) -> None:
    grading, output = checked(tmp_path, f"echo '{SPLIT}'; exit 1")

    assert json.loads(grading) == {"result": "too-big", "commit": "abc", "reason": SPLIT}
    assert f"::error::{SPLIT}" in output


def test_a_pr_within_the_budget_is_left_to_the_grading(tmp_path: Path) -> None:
    assert checked(tmp_path, "echo '3 engine mutants'; exit 0") == ("", "3 engine mutants\n")


@pytest.mark.parametrize("tool", ["exit 2", "echo Traceback >&2; exit 1"])
def test_a_size_that_cant_be_counted_is_left_to_the_grading(tmp_path: Path, tool: str) -> None:
    grading, output = checked(tmp_path, tool)

    assert grading == ""
    assert "::warning::" in output


def test_an_earlier_grading_is_kept(tmp_path: Path) -> None:
    earlier = json.dumps({"result": "skipped", "commit": "abc", "reason": "slow"})

    assert checked(tmp_path, "exit 1", earlier)[0] == earlier


def test_why_the_mutants_cant_be_counted_reaches_the_log(tmp_path: Path) -> None:
    grading, output = checked(tmp_path, "echo 'The mutants could not be listed: no mutmut'; exit 2")

    assert grading == ""
    assert "The mutants could not be listed: no mutmut\n::warning::" in output
