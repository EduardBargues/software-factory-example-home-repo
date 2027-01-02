import subprocess
from pathlib import Path

from checks.python.covered_code.quiet_run import run_quietly
from checks.typescript.engine_files import ENGINE, TEST_FILE

NO_TEST_RUNS = "--test-skip-pattern=."
NODE_TEST = ("node", "--test", "--experimental-test-coverage", "--test-reporter=lcov")


def engine_ran(repo: Path, engine: Path, tests: list[Path], scratch: Path) -> set[str]:
    packages = engine / "node_modules"
    if not packages.exists():
        packages.symlink_to(repo.resolve() / ENGINE / "node_modules")
    named = sorted({test for found in tests for test in _engine_tests_of(engine, found)})
    if not named:
        return set()
    try:
        tested_report = scratch / "tested.lcov"  # pragma: no mutate
        imported_report = scratch / "imported.lcov"  # pragma: no mutate
        tested = _engine_calls(engine, named, tested_report, [])
        imported = _engine_calls(engine, named, imported_report, [NO_TEST_RUNS])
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
    run_quietly([*NODE_TEST, f"--test-reporter-destination={report}", *only, *tests], engine)
    calls: dict[tuple[str, str], int] = {}
    source = ""  # pragma: no mutate
    written = report.read_bytes().decode() if report.is_file() else ""  # pragma: no mutate
    for line in written.splitlines():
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
