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
MUTANT_LISTER = Path(__file__).with_name("list_mutants.mjs")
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


class LocatedMutant(TypedDict):
    mutatorName: str
    location: Location


class StrykerMutant(LocatedMutant):
    status: str
    replacement: str


class MutatedFile(TypedDict):
    source: str
    mutants: list[StrykerMutant]


class StrykerReport(TypedDict):
    files: dict[str, MutatedFile]


class ListedMutant(LocatedMutant):
    fileName: str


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
        mutate = _to_mutate(engine, packages, lines, scope)
        if isinstance(mutate, Stopped):
            return mutate
        if not mutate:
            return []
        options = {
            "testRunner": "tap",
            "plugins": ["@stryker-mutator/tap-runner"],
            "tap": {
                "testFiles": ["**/*.test.ts"],
                "nodeArgs": ["--test-reporter=tap", "-r", "{{hookFile}}", "{{testFile}}"],
            },
            "mutate": mutate,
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


def count_engine_mutants(repo: Path, packages: Path, lines: Lines) -> int | Stopped:
    listed = _new_mutants(repo.resolve() / ENGINE, packages, lines)
    return listed if isinstance(listed, Stopped) else len(listed)


def _to_mutate(engine: Path, packages: Path, lines: Lines, scope: Scope) -> list[str] | Stopped:
    if scope != "changes":
        return [Path(file).relative_to(ENGINE).as_posix() for file in lines]
    listed = _new_mutants(engine, packages, lines)
    if isinstance(listed, Stopped):
        return listed
    return list(dict.fromkeys(_mutate_range(mutant) for mutant in listed))


def _new_mutants(engine: Path, packages: Path, lines: Lines) -> list[ListedMutant] | Stopped:
    names = [Path(file).relative_to(ENGINE).as_posix() for file in lines]
    listing = subprocess.run(
        ["node", str(MUTANT_LISTER), str(packages), *names],
        cwd=engine,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        check=False,
    )
    if listing.returncode != 0:
        return Stopped("StrykerJS", listing.stdout, by_the_tests=False)
    listed: list[ListedMutant] = json.loads(listing.stdout)
    return [
        mutant
        for mutant in listed
        if _breaks_a_change(mutant, _changed_in(lines, mutant["fileName"]))
    ]


def _mutate_range(mutant: ListedMutant) -> str:
    start, end = mutant["location"]["start"], mutant["location"]["end"]
    return (
        f"{mutant['fileName']}:{start['line']}:{start['column'] - 1}"
        f"-{end['line']}:{end['column'] - 1}"
    )


def _changed_in(lines: Lines, name: str) -> list[int]:
    return lines[str(ENGINE / name)]


def _mutants(report: StrykerReport, lines: Lines, scope: Scope) -> list[Mutant]:
    found = [
        Mutant(
            file=str(ENGINE / name),
            line=mutant["location"]["start"]["line"],
            status=STATUSES[mutant["status"]],
            diff=_diff(str(ENGINE / name), mutated["source"], mutant),
            new=any(_changed(mutant, _changed_in(lines, name))),
        )
        for name, mutated in report["files"].items()
        for mutant in mutated["mutants"]
        if mutant["status"] in STATUSES
        and (scope != "changes" or _breaks_a_change(mutant, _changed_in(lines, name)))
    ]
    return sorted(found, key=lambda mutant: (mutant.file, mutant.line, mutant.diff))


def _breaks_a_change(mutant: LocatedMutant, changed: list[int]) -> bool:
    touched = _changed(mutant, changed)
    return all(touched) if mutant["mutatorName"] in EMPTIES_A_CONTAINER else any(touched)


def _changed(mutant: LocatedMutant, changed: list[int]) -> list[bool]:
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
