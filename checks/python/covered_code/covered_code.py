import json
import subprocess
from os import environ, pathsep
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git, known_commit
from checks.python.mutation_run.interface import code_to_grade, earlier_repo, repo_settings
from checks.python.repo_python import python_of

LONGEST = 5 * 60
CHANGED_BEFORE = ("diff", "--name-only", "-z", "--no-renames", "--relative", "--diff-filter=MD")
PYTEST = ("-m", "pytest", "-q", "-p", "no:cacheprovider", "--cov-context=test", "--cov-report=")
NO_FLOOR = "--cov-fail-under=0"
REPORT = ("-m", "coverage", "json", "-q", "--show-contexts")


def covered_code(repo: Path, base: str) -> list[str]:
    commit = known_commit(base, repo)
    if commit is None:
        return []
    listed = git(*CHANGED_BEFORE, commit, cwd=repo).stdout.split("\0")
    tests = sorted({_run_for(file) for file in listed if _is_python_test(file)})
    if not tests:
        return []
    with earlier_repo(repo, commit) as earlier, TemporaryDirectory() as scratch:
        ran = _python_ran(python_of(repo), earlier, tests, Path(scratch))
    return sorted(ran & set(code_to_grade(repo)))


def _is_python_test(file: str) -> bool:
    return file.endswith(".py") and "tests" in Path(file).parts


def _run_for(test: str) -> str:
    return test if Path(test).name.startswith("test_") else str(Path(test).parent)


def _python_ran(python: Path, earlier: Path, tests: list[str], scratch: Path) -> set[str]:
    packages = repo_settings(earlier).packages
    data, report = scratch / "coverage", scratch / "coverage.json"
    roots = [str((earlier / package).parent) for package in packages]
    env = {
        **environ,
        "COVERAGE_FILE": str(data),
        "PYTHONPATH": pathsep.join(filter(None, [*roots, environ.get("PYTHONPATH")])),
    }
    measure = [*PYTEST, NO_FLOOR, *(f"--cov={package}" for package in packages), *tests]
    try:
        _run([python, *measure], earlier, env)
    except subprocess.TimeoutExpired:
        return set()
    _run([python, *REPORT, "-o", str(report)], earlier, env)
    if not report.is_file():
        return set()
    measured = json.loads(report.read_text(encoding="utf-8"))["files"]
    return {
        file
        for file, lines in measured.items()
        if any(any(contexts) for contexts in lines["contexts"].values())
    }


def _run(command: list[str | Path], cwd: Path, env: dict[str, str]) -> None:
    subprocess.run(command, cwd=cwd, env=env, capture_output=True, check=False, timeout=LONGEST)
