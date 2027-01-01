from checks.python.mutation_run.broken_copy import NO_TESTS, SURVIVED, Lines, Mutant, Scope
from checks.python.mutation_run.stryker_diff import mutant_diff
from checks.python.mutation_run.stryker_types import LocatedMutant, StrykerReport
from checks.typescript.engine_files import ENGINE

STATUSES = {
    "Killed": "killed",
    "Timeout": "timeout",
    "RuntimeError": "killed",
    "Survived": SURVIVED,
    "NoCoverage": NO_TESTS,
}
EMPTIES_A_CONTAINER = ("ArrayDeclaration", "ArrowFunction", "BlockStatement", "ObjectLiteral")


def changed_in(lines: Lines, name: str) -> list[int]:
    return lines[str(ENGINE / name)]


def report_mutants(report: StrykerReport, lines: Lines, scope: Scope) -> list[Mutant]:
    found = [
        Mutant(
            file=str(ENGINE / name),
            line=mutant["location"]["start"]["line"],
            status=STATUSES[mutant["status"]],
            diff=mutant_diff(str(ENGINE / name), mutated["source"], mutant),
            new=any(_changed(mutant, changed_in(lines, name))),
        )
        for name, mutated in report["files"].items()
        for mutant in mutated["mutants"]
        if mutant["status"] in STATUSES
        and (scope != "changes" or breaks_a_change(mutant, changed_in(lines, name)))
    ]
    return sorted(found, key=lambda mutant: (mutant.file, mutant.line, mutant.diff))


def breaks_a_change(mutant: LocatedMutant, changed: list[int]) -> bool:
    touched = _changed(mutant, changed)
    return all(touched) if mutant["mutatorName"] in EMPTIES_A_CONTAINER else any(touched)


def _changed(mutant: LocatedMutant, changed: list[int]) -> list[bool]:
    span = range(mutant["location"]["start"]["line"], mutant["location"]["end"]["line"] + 1)
    return [line in changed for line in span]
