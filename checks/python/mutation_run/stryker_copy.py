import json
import subprocess
from difflib import unified_diff
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TypedDict

from checks.python.mutation_run.broken_copy import (
    NO_TESTS,
    SURVIVED,
    Lines,
    Mutant,
    Scope,
    Stopped,
    copy_working_files,
)
from checks.typescript.engine_files import ENGINE

STRYKER = "node_modules/@stryker-mutator/core/bin/stryker.js"
TESTS_FAILED = "There were failed tests in the initial test run"
STATUSES = {
    "Killed": "killed",
    "Timeout": "timeout",
    "RuntimeError": "killed",
    "Survived": SURVIVED,
    "NoCoverage": NO_TESTS,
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


def engine_packages(repo: Path) -> Path:
    return repo.resolve() / ENGINE / "node_modules"


def break_an_engine_copy(
    repo: Path, packages: Path, lines: Lines, scope: Scope
) -> list[Mutant] | Stopped:
    with TemporaryDirectory(prefix="mutation-run-") as scratch:
        copy = Path(scratch).resolve() / "repo"
        report = copy.with_name("report.json")
        config = copy.with_name("stryker.json")
        copy_working_files(repo, copy)
        engine = copy / ENGINE
        (engine / "node_modules").symlink_to(packages)
        options = {
            "testRunner": "tap",
            "plugins": ["@stryker-mutator/tap-runner"],
            "tap": {
                "testFiles": ["**/*.test.ts"],
                "nodeArgs": ["--test-reporter=tap", "-r", "{{hookFile}}", "{{testFile}}"],
            },
            "mutate": [Path(file).relative_to(ENGINE).as_posix() for file in lines],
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
        return _mutants(json.loads(report.read_text(encoding="utf-8")), lines, scope)


def _mutants(report: StrykerReport, lines: Lines, scope: Scope) -> list[Mutant]:
    found = [
        Mutant(
            file=str(ENGINE / name),
            line=mutant["location"]["start"]["line"],
            status=STATUSES[mutant["status"]],
            diff=_diff(str(ENGINE / name), mutated["source"], mutant),
            new=any(_changed(mutant, lines[str(ENGINE / name)])),
        )
        for name, mutated in report["files"].items()
        for mutant in mutated["mutants"]
        if mutant["status"] in STATUSES
        and (scope != "changes" or _breaks_a_change(mutant, lines[str(ENGINE / name)]))
    ]
    return sorted(found, key=lambda mutant: (mutant.file, mutant.line, mutant.diff))


def _breaks_a_change(mutant: StrykerMutant, changed: list[int]) -> bool:
    touched = _changed(mutant, changed)
    return all(touched) if mutant["mutatorName"] in EMPTIES_A_CONTAINER else any(touched)


def _changed(mutant: StrykerMutant, changed: list[int]) -> list[bool]:
    span = range(mutant["location"]["start"]["line"], mutant["location"]["end"]["line"] + 1)
    return [line in changed for line in span]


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
