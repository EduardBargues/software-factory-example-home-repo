import json
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.python.mutation_run.broken_copy import Lines, Mutant, Scope, Stopped, copy_working_files
from checks.python.mutation_run.engine_listing import mutate_range, new_mutants
from checks.python.mutation_run.stryker_report import report_mutants
from checks.python.mutation_run.stryker_run import run_stryker
from checks.typescript.engine_files import ENGINE


def engine_packages(repo: Path) -> Path:
    return repo.resolve() / ENGINE / "node_modules"


def break_an_engine_copy(
    repo: Path, packages: Path, lines: Lines, scope: Scope
) -> list[Mutant] | Stopped:
    with TemporaryDirectory(prefix="mutation-run-") as scratch:  # pragma: no mutate
        copy = Path(scratch).resolve() / "repo"  # pragma: no mutate
        report = copy.with_name("report.json")  # pragma: no mutate
        copy_working_files(repo, copy)
        engine = copy / ENGINE
        (engine / "node_modules").symlink_to(packages)
        mutate = _to_mutate(engine, packages, lines, scope)
        if isinstance(mutate, Stopped):
            return mutate
        if not mutate:
            return []
        stopped = run_stryker(engine, mutate, report)
        if stopped is not None:
            return stopped
        return report_mutants(json.loads(report.read_bytes()), lines, scope)


def count_engine_mutants(repo: Path, packages: Path, lines: Lines) -> int | Stopped:
    counted = engine_mutants_by_file(repo, packages, lines)
    return counted if isinstance(counted, Stopped) else sum(counted.values())


def engine_mutants_by_file(repo: Path, packages: Path, lines: Lines) -> dict[str, int] | Stopped:
    listed = new_mutants(repo.resolve() / ENGINE, packages, lines)
    if isinstance(listed, Stopped):
        return listed
    return dict(Counter((ENGINE / mutant["fileName"]).as_posix() for mutant in listed))


def _to_mutate(engine: Path, packages: Path, lines: Lines, scope: Scope) -> list[str] | Stopped:
    if scope != "changes":
        return [Path(file).relative_to(ENGINE).as_posix() for file in lines]
    listed = new_mutants(engine, packages, lines)
    if isinstance(listed, Stopped):
        return listed
    return list(dict.fromkeys(mutate_range(mutant) for mutant in listed))
