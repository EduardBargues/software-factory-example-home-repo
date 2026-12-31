import json
import os
import subprocess
from pathlib import Path

import pytest

HUB = Path(__file__).resolve().parents[2]
SCRIPT = HUB / ".github/actions/grade-tests/grade.sh"
GRADING = {"result": "nothing-to-grade", "commit": "abc", "reason": "no code"}
RUN_IT = '#!/bin/sh\n[ "$1 $2 $3" = "-k 30s 26m" ] || exit 9\nshift 3\nexec "$@"\n'


def fake(folder: Path, name: str, script: str) -> None:
    command = folder / name
    command.write_text(script, encoding="utf-8")
    command.chmod(0o755)


def grade(
    tmp_path: Path, *, tool: str = "exit 0", timeout: str = RUN_IT, earlier: str = ""
) -> object:
    repo = tmp_path / "repo"
    fakes = tmp_path / "bin"
    repo.mkdir()
    fakes.mkdir()
    asked = f'[ "$*" = "tool run --from {HUB} grade-tests base1" ] || exit 9'
    fake(fakes, "uv", f"#!/bin/sh\n{asked}\n{tool}\n")
    fake(fakes, "timeout", timeout)
    grading = tmp_path / "test-grading.json"
    grading.write_text(earlier, encoding="utf-8")
    subprocess.run(
        [str(SCRIPT)],
        cwd=repo,
        check=True,
        env={
            "PATH": f"{fakes}{os.pathsep}{os.environ['PATH']}",
            "HUB_DIR": str(HUB),
            "COMMIT": "abc",
            "BASE": "base1",
            "GRADING": str(grading),
            "MINUTES": "26",
        },
    )
    written: object = json.loads(grading.read_text(encoding="utf-8"))
    return written


def test_the_grading_is_written(tmp_path: Path) -> None:
    assert grade(tmp_path, tool=f"echo '{json.dumps(GRADING)}'") == GRADING


def test_an_earlier_grading_is_kept(tmp_path: Path) -> None:
    assert grade(tmp_path, tool="exit 1", earlier=json.dumps(GRADING)) == GRADING


@pytest.mark.parametrize(
    ("tool", "timeout", "reason"),
    [
        ("echo half; exit 1", RUN_IT, "the grading failed, see the run log"),
        ("exit 0", "#!/bin/sh\nexit 124\n", "it took longer than 26 minutes"),
        ("exit 0", "#!/bin/sh\nexit 137\n", "it took longer than 26 minutes"),
    ],
)
def test_a_grading_that_stops_is_skipped(
    tmp_path: Path, tool: str, timeout: str, reason: str
) -> None:
    skipped = {"result": "skipped", "commit": "abc", "reason": reason}
    assert grade(tmp_path, tool=tool, timeout=timeout) == skipped
