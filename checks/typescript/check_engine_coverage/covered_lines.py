from pathlib import Path

from checks.python.mutation_run.interface import changed_lines
from checks.typescript.engine_files import ENGINE, counted_files, engine_files

REPORT = ENGINE / "coverage.lcov"


def take_covered_lines() -> dict[str, set[int]]:
    covered: dict[str, set[int]] = {}
    source = ""
    for line in REPORT.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition(":")
        if key == "SF":
            source = value
            covered.setdefault(source, set())
        elif key == "DA":
            number, _, hits = value.partition(",")
            if int(hits) > 0:
                covered[source].add(int(number))
    REPORT.unlink()
    return covered


def percent_of(hit: int, total: int) -> float:
    return hit * 10_000 // total / 100


def line_percent(covered: dict[str, set[int]], composition_roots: set[str]) -> float:
    files = counted_files(engine_files(), composition_roots)
    total = sum(len((ENGINE / name).read_bytes().splitlines()) for name in files)
    return percent_of(sum(len(covered.get(name, set())) for name in files), total)


def changed_percent(
    covered: dict[str, set[int]], composition_roots: set[str], base: str
) -> float | None:
    in_engine = {
        Path(path).relative_to(ENGINE).as_posix(): lines
        for path, lines in changed_lines(Path("."), base).items()
        if Path(path).is_relative_to(ENGINE)
    }
    changed = {name: in_engine[name] for name in counted_files(in_engine, composition_roots)}
    total = sum(len(lines) for lines in changed.values())
    if not total:
        return None
    hit = sum(len(covered.get(name, set()) & set(lines)) for name, lines in changed.items())
    return percent_of(hit, total)
