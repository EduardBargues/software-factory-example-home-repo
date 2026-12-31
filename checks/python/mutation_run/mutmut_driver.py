import json
import sys
from collections.abc import Iterator
from pathlib import Path

from mutmut import __main__ as mutmut
from mutmut.mutation.data import SourceFileMutationData
from mutmut.mutation.diff_apply import get_diff_for_mutant
from mutmut.stats import status_by_exit_code
from mutmut.utils.file_utils import walk_mutatable_files

Lines = dict[str, list[int]]
Found = tuple[SourceFileMutationData, str, int, bool]

generate = mutmut.create_mutants


def mutated_files() -> Iterator[SourceFileMutationData]:
    for path in walk_mutatable_files():
        data = SourceFileMutationData(path=path)
        data.load()
        yield data


def mutants(wanted: Lines | None, scope: str) -> list[Found]:
    found = []
    for data in mutated_files():
        for name in data.exit_code_by_key:
            span = data.source_span_by_key.get(name)
            first, last = (span.start_line, span.end_line) if span else (1, 1)
            lines = wanted[str(data.path)] if wanted else []
            changed = any(first <= line <= last for line in lines)
            if changed or scope != "changes":
                found.append((data, name, first, changed))
    return found


def status_of(data: SourceFileMutationData, name: str) -> str:
    exit_code = data.exit_code_by_key[name]
    return "no tests" if exit_code is None else status_by_exit_code[exit_code]


def write_report(wanted: Lines | None, scope: str, report: Path, mode: str) -> None:
    entries = [
        {
            "file": str(data.path),
            "line": line,
            "status": status_of(data, name),
            "diff": "" if mode == "list" else get_diff_for_mutant(name, path=data.path),
            "new": changed,
        }
        for data, name, line, changed in mutants(wanted, scope)
    ]
    report.write_text(json.dumps(entries), encoding="utf-8")


def main(wanted_file: str, scope: str, report_file: str, mode: str) -> None:
    wanted: Lines | None = json.loads(Path(wanted_file).read_text(encoding="utf-8"))
    selected: list[str] = []

    def generate_and_select(max_children: int) -> mutmut.MutantGenerationStats:
        stats = generate(max_children)
        selected.extend(name for _, name, _, _ in mutants(wanted, scope))
        if not selected or mode == "list":
            raise SystemExit(0)
        return stats

    mutmut.create_mutants = generate_and_select
    try:
        mutmut._run(selected, None)
    finally:
        write_report(wanted, scope, Path(report_file), mode)


if __name__ == "__main__":
    main(*sys.argv[1:])
