import json
import subprocess
from os import environ, pathsep
from pathlib import Path

from checks.python.covered_code.quiet_run import run_quietly
from checks.python.mutation_run.interface import repo_settings

PYTEST = ("-m", "pytest", "-q", "-p", "no:cacheprovider", "--continue-on-collection-errors")
COVERAGE = ("--cov-context=test", "--cov-report=", "--cov-fail-under=0")
REPORT = ("-m", "coverage", "json", "-q", "--show-contexts")
JSON_REPORT = "coverage.json"


def run_target_for(earlier: Path, test: Path) -> str:
    if test.name.startswith("test_"):
        return test.as_posix()
    folder = test.parent
    while folder != folder.parent and not any((earlier / folder).rglob("test_*.py")):
        folder = folder.parent
    return folder.as_posix()


def python_ran(python: Path, earlier: Path, tests: list[str], scratch: Path) -> set[str]:
    packages = repo_settings(earlier).packages
    report = scratch / JSON_REPORT
    roots = [str((earlier / package).parent) for package in packages]
    env = {**environ, "PYTHONPATH": pathsep.join(roots)}
    measure = [*PYTEST, *COVERAGE, *(f"--cov={package}" for package in packages), *tests]
    try:
        run_quietly([python, *measure], earlier, env)
        run_quietly([python, *REPORT, "-o", str(report)], earlier, env)
    except subprocess.TimeoutExpired:
        return set()
    if not report.is_file():
        return set()
    measured = json.loads(report.read_bytes())["files"]
    return {
        file
        for file, lines in measured.items()
        if any(any(contexts) for contexts in lines["contexts"].values())
    }
