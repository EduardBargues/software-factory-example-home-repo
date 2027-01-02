import argparse
import os
import re
import subprocess
from pathlib import Path

FAIL_UNDER = re.compile(r"^fail_under = (\d+)", re.MULTILINE)
FAIL_UNDER_LINE = re.compile(r"^fail_under = .*$", re.MULTILINE)


def coverage_total() -> tuple[int, str]:
    report = subprocess.run(
        ["uv", "run", "coverage", "report"], capture_output=True, text=True, check=True
    ).stdout
    for line in report.splitlines():
        if line.startswith("TOTAL"):
            total = line.split()
            return int(total[1]), total[-1].removesuffix("%")
    return 0, "0"  # pragma: no mutate


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="bump-coverage-baseline")
    parser.add_argument("--cap", type=int, default=90)
    parser.add_argument("--min-statements", type=int, default=10)
    parser.add_argument("--pyproject", type=Path, default=Path("pyproject.toml"))
    args = parser.parse_args(argv)
    if os.environ.get("CI") or not Path(".coverage").is_file():
        return 0
    statements, percent = coverage_total()
    if statements < args.min_statements:
        return 0
    new = min(int(percent.split(".")[0]), args.cap)
    text = args.pyproject.read_text(encoding="utf-8")  # pragma: no mutate
    found = FAIL_UNDER.search(text)
    current = int(found.group(1)) if found else 0
    if new <= current:
        return 0
    raised = FAIL_UNDER_LINE.sub(f"fail_under = {new}", text)
    args.pyproject.write_text(raised, encoding="utf-8")  # pragma: no mutate
    print(
        f"Coverage improved to {percent}% — raised the baseline {current}% -> {new}% "
        f"in {args.pyproject}."
    )
    print(f"Commit the updated {args.pyproject} and push again.")
    return 1
