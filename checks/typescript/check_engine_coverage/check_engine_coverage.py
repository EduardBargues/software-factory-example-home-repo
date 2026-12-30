import json
from pathlib import Path

from checks.common.git_base import merge_base, text_at
from checks.python.mutation_run.interface import changed_lines
from checks.typescript.engine_files import BASELINE, ENGINE, counted_files, engine_files

REPORT = ENGINE / "coverage.lcov"
CHANGED_FLOOR = 90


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
            if int(hits.split(",")[0]) > 0:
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


def base_floor(base: str) -> float | None:
    text = text_at(base, BASELINE)
    floor = json.loads(text).get("floor") if text is not None else None
    return float(floor) if floor is not None else None


def main() -> int:
    if not BASELINE.is_file():
        print(f"engine-coverage: {BASELINE} is missing. Restore it from the default branch.")
        return 1
    if not REPORT.is_file():
        print(f"engine-coverage: no fresh {REPORT}. Run `npm --prefix {ENGINE} test` first.")
        return 1
    committed = json.loads(BASELINE.read_text(encoding="utf-8"))
    floor = float(committed["floor"])
    composition_roots = set(committed["composition_roots"])
    base = merge_base()
    previous = base_floor(base)
    if previous is not None and not floor >= previous:
        print(
            f"engine-coverage: {BASELINE} says {floor:.2f}%, but {base} has {previous:.2f}%. "
            "The floor can't be lowered; restore it."
        )
        return 1
    covered = take_covered_lines()
    percent = line_percent(covered, composition_roots)
    if percent < floor:
        print(
            f"engine-coverage: line coverage is {percent:.2f}%, below the floor "
            f"{floor:.2f}% in {BASELINE}. Cover the change with scenarios."
        )
        return 1
    changed = changed_percent(covered, composition_roots, base)
    if changed is not None and changed < CHANGED_FLOOR:
        print(
            f"engine-coverage: {changed:.2f}% of the changed engine lines are covered, "
            f"below {CHANGED_FLOOR}%. Cover the change with scenarios."
        )
        return 1
    return 0
