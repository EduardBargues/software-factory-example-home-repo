import json
import subprocess
from difflib import unified_diff
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TypedDict

from checks.common.git_base import git
from checks.python.mutation_run.broken_copy import Lines, Mutant, Stopped, copy_working_files
from checks.typescript.engine_files import ENGINE, TEST_CODE

BASELINE = ENGINE / "coverage-baseline.json"
STRYKER = "node_modules/@stryker-mutator/core/bin/stryker.js"
TESTS_FAILED = "There were failed tests in the initial test run"
STATUSES = {
    "Killed": "killed",
    "Timeout": "timeout",
    "RuntimeError": "killed",
    "Survived": "survived",
    "NoCoverage": "no tests",
}
EMPTIES_A_CONTAINER = ("ArrayDeclaration", "ArrowFunction", "BlockStatement", "ObjectLiteral")


class Position(TypedDict):
    line: int
    column: int


class Location(TypedDict):
    start: Position
    end: Position


class StrykerMutant(TypedDict):
    mutatorName: str
    status: str
    replacement: str
    location: Location


class MutatedFile(TypedDict):
    source: str
    mutants: list[StrykerMutant]


class StrykerReport(TypedDict):
    files: dict[str, MutatedFile]


def engine_code(repo: Path) -> list[str]:
    baseline = repo / BASELINE
    if not baseline.is_file():
        return []
    roots = json.loads(baseline.read_text(encoding="utf-8"))["composition_roots"]
    listed = git(
        *("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", f"{ENGINE}/*.ts"),
        cwd=repo,
    ).stdout
    names = [Path(path).relative_to(ENGINE).as_posix() for path in listed.split("\0") if path]
    return [
        str(ENGINE / name)
        for name in names
        if name not in roots and not TEST_CODE.search(name) and (repo / ENGINE / name).is_file()
    ]


def break_an_engine_copy(repo: Path, lines: Lines | None) -> list[Mutant] | Stopped:
    with TemporaryDirectory(prefix="mutation-run-") as scratch:
        copy = Path(scratch).resolve() / "repo"
        report = copy.with_name("report.json")
        config = copy.with_name("stryker.json")
        copy_working_files(repo, copy)
        engine = copy / ENGINE
        (engine / "node_modules").symlink_to(repo.resolve() / ENGINE / "node_modules")
        options = {
            "testRunner": "tap",
            "plugins": ["@stryker-mutator/tap-runner"],
            "tap": {
                "testFiles": ["**/*.test.ts"],
                "nodeArgs": ["--test-reporter=tap", "-r", "{{hookFile}}", "{{testFile}}"],
            },
            "mutate": [
                _in_the_engine(file) for file in (engine_code(repo) if lines is None else lines)
            ],
            "inPlace": True,
            "tempDirName": str(copy.with_name("stryker")),
            "reporters": ["json"],
            "jsonReporter": {"fileName": str(report)},
            "allowConsoleColors": False,
        }
        config.write_text(json.dumps(options), encoding="utf-8")
        run = subprocess.run(
            ["node", STRYKER, "run", str(config)],
            cwd=engine,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",
            check=False,
        )
        if run.returncode != 0:
            return Stopped("StrykerJS", run.stdout, by_the_tests=TESTS_FAILED in run.stdout)
        return _mutants(json.loads(report.read_text(encoding="utf-8")), lines)


def _in_the_engine(file: str) -> str:
    return Path(file).relative_to(ENGINE).as_posix()


def _mutants(report: StrykerReport, lines: Lines | None) -> list[Mutant]:
    found = [
        Mutant(
            file=str(ENGINE / name),
            line=mutant["location"]["start"]["line"],
            status=STATUSES[mutant["status"]],
            diff=_diff(str(ENGINE / name), mutated["source"], mutant),
        )
        for name, mutated in report["files"].items()
        for mutant in mutated["mutants"]
        if mutant["status"] in STATUSES
        and (lines is None or _breaks_a_change(mutant, lines[str(ENGINE / name)]))
    ]
    return sorted(found, key=lambda mutant: (mutant.file, mutant.line, mutant.diff))


def _breaks_a_change(mutant: StrykerMutant, changed: list[int]) -> bool:
    span = range(mutant["location"]["start"]["line"], mutant["location"]["end"]["line"] + 1)
    touched = [line in changed for line in span]
    return all(touched) if mutant["mutatorName"] in EMPTIES_A_CONTAINER else any(touched)


def _diff(file: str, source: str, mutant: StrykerMutant) -> str:
    before, _ = _split(source, mutant["location"]["start"])
    _, after = _split(source, mutant["location"]["end"])
    broken = f"{before}{mutant['replacement']}{after}"
    return "\n".join(
        unified_diff(source.splitlines(), broken.splitlines(), file, file, lineterm="")
    )


def _split(source: str, position: Position) -> tuple[str, str]:
    lines = source.split("\n")
    index = position["line"] - 1
    line = lines[index].encode("utf-16-le")
    column = (position["column"] - 1) * 2
    before = "\n".join([*lines[:index], line[:column].decode("utf-16-le")])
    after = "\n".join([line[column:].decode("utf-16-le"), *lines[index + 1 :]])
    return before, after
