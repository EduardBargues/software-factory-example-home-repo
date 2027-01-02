import json
import subprocess
import tempfile
from pathlib import Path

from checks.python.mutation_run.interface import Lines, changed_lines
from checks.python.repo_python import run_module

LONGEST = 5 * 60


def changed_coverage(repo: Path, base: str) -> float | None:
    with tempfile.TemporaryDirectory() as folder:
        covered = Path(folder) / "coverage.xml"
        report = Path(folder) / "changed.json"  # pragma: no mutate
        diff = Path(folder) / "changed.diff"  # pragma: no mutate
        diff.write_bytes(_diff_of(changed_lines(repo, base)).encode())
        try:
            run_module(
                repo,
                "pytest",
                f"--cov-report=xml:{covered}",
                seconds=LONGEST,  # pragma: no mutate
            )
        except subprocess.TimeoutExpired:
            return None
        run_module(
            repo,
            "diff_cover.diff_cover_tool",
            str(covered),
            f"--diff-file={diff}",
            f"--format=json:{report}",
        )
        if not report.exists():
            return None
        measured = json.loads(report.read_bytes())
    lines: int = measured["total_num_lines"]
    missed: int = measured["total_num_violations"]
    return round(100 - missed * 100 / lines, 2) if lines else None


def _diff_of(changed: Lines) -> str:
    return "".join(
        f"diff --git a/{file} b/{file}\n" + "".join(f"@@ -0,0 +{line} @@\n+\n" for line in lines)
        for file, lines in changed.items()
    )
