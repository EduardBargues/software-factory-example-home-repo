import json
import tempfile
from pathlib import Path

from checks.python.repo_python import run_module


def changed_coverage(repo: Path, base: str) -> float | None:
    with tempfile.TemporaryDirectory() as folder:
        covered = Path(folder) / "coverage.xml"
        report = Path(folder) / "changed.json"
        run_module(repo, "pytest", f"--cov-report=xml:{covered}")
        run_module(
            repo,
            "diff_cover.diff_cover_tool",
            str(covered),
            f"--compare-branch={base}",
            f"--format=json:{report}",
        )
        if not report.exists():
            return None
        measured = json.loads(report.read_text(encoding="utf-8"))
    lines: int = measured["total_num_lines"]
    missed: int = measured["total_num_violations"]
    return round(100 - missed * 100 / lines, 2) if lines else None
