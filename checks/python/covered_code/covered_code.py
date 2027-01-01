import json
import subprocess
from os import environ, pathsep
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git, known_commit
from checks.python.mutation_run.interface import code_to_grade, earlier_repo, repo_settings
from checks.python.repo_python import python_of
from checks.typescript.engine_files import ENGINE, TEST_CODE, TEST_FILE

LONGEST_SECONDS = 5 * 60
CHANGED_BEFORE = ("diff", "--name-only", "-z", "--no-renames", "--relative", "--diff-filter=MD")
PYTEST = ("-m", "pytest", "-q", "-p", "no:cacheprovider", "--continue-on-collection-errors")
COVERAGE = ("--cov-context=test", "--cov-report=", "--cov-fail-under=0")
REPORT = ("-m", "coverage", "json", "-q", "--show-contexts")
TESTS = "*.test.ts"
NO_TEST_RUNS = "--test-skip-pattern=."
NODE_TEST = ("node", "--test", "--experimental-test-coverage", "--test-reporter=lcov")


def covered_code(repo: Path, base: str) -> list[str]:
    commit = known_commit(base, repo)
    if commit is None:
        return []
    listed = git(*CHANGED_BEFORE, commit, cwd=repo).stdout.split("\0")
    changed = [Path(file) for file in listed if _is_python_test(file)]
    engine = [Path(file).relative_to(ENGINE) for file in listed if _is_engine_test(file)]
    if not changed and not engine:
        return []
    with earlier_repo(repo, commit) as earlier, TemporaryDirectory() as scratch:
        tests = sorted({_run_for(earlier, test) for test in changed})
        ran = _python_ran(python_of(repo), earlier, tests, Path(scratch)) if tests else set()
        ran |= _engine_ran(repo, earlier / ENGINE, engine, Path(scratch)) if engine else set()
    return sorted(ran & set(code_to_grade(repo)))


def _is_python_test(file: str) -> bool:
    return file.endswith(".py") and "tests" in Path(file).parts


def _is_engine_test(file: str) -> bool:
    inside = Path(file).is_relative_to(ENGINE)
    return inside and bool(TEST_CODE.search(Path(file).relative_to(ENGINE).as_posix()))


def _run_for(earlier: Path, test: Path) -> str:
    if test.name.startswith("test_"):
        return test.as_posix()
    folder = test.parent
    while folder != folder.parent and not any((earlier / folder).rglob("test_*.py")):
        folder = folder.parent
    return folder.as_posix()


def _python_ran(python: Path, earlier: Path, tests: list[str], scratch: Path) -> set[str]:
    packages = repo_settings(earlier).packages
    report = scratch / "coverage.json"
    roots = [str((earlier / package).parent) for package in packages]
    env = {**environ, "PYTHONPATH": pathsep.join(roots)}
    measure = [*PYTEST, *COVERAGE, *(f"--cov={package}" for package in packages), *tests]
    try:
        _run([python, *measure], earlier, env)
        _run([python, *REPORT, "-o", str(report)], earlier, env)
    except subprocess.TimeoutExpired:
        return set()
    if not report.is_file():
        return set()
    measured = json.loads(report.read_text(encoding="utf-8"))["files"]
    return {
        file
        for file, lines in measured.items()
        if any(any(contexts) for contexts in lines["contexts"].values())
    }


def _engine_ran(repo: Path, engine: Path, tests: list[Path], scratch: Path) -> set[str]:
    packages = engine / "node_modules"
    if not packages.exists():
        packages.symlink_to(repo.resolve() / ENGINE / "node_modules")
    named = sorted({test for found in tests for test in _engine_tests_of(engine, found)})
    if not named:
        return set()
    try:
        tested = _engine_calls(engine, named, scratch / "tested.lcov", [])
        imported = _engine_calls(engine, named, scratch / "imported.lcov", [NO_TEST_RUNS])
    except subprocess.TimeoutExpired:
        return set()
    return {
        source
        for source, function in tested
        if tested[source, function] > imported.get((source, function), 0)
    }


def _engine_calls(
    engine: Path, tests: list[str], report: Path, only: list[str]
) -> dict[tuple[str, str], int]:
    _run(
        [*NODE_TEST, f"--test-reporter-destination={report}", *only, *tests], engine, dict(environ)
    )
    calls: dict[tuple[str, str], int] = {}
    source = ""
    for line in report.read_text(encoding="utf-8").splitlines() if report.is_file() else []:
        key, _, value = line.partition(":")
        if key == "SF":
            source = str(ENGINE / value)
        elif key == "FNDA":
            count, _, function = value.partition(",")
            calls[source, function] = int(count)
    return calls


def _engine_tests_of(engine: Path, test: Path) -> list[str]:
    if TEST_FILE.search(test.name):
        return [test.as_posix()]
    for folder in test.parents:
        found = [
            path.relative_to(engine).as_posix() for path in (engine / folder).rglob("*.test.ts")
        ]
        if found:
            return found
    return []


def _run(command: list[str | Path], cwd: Path, env: dict[str, str]) -> None:
    subprocess.run(
        command, cwd=cwd, env=env, capture_output=True, check=False, timeout=LONGEST_SECONDS
    )
