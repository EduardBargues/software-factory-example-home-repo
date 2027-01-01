import json

from checks.common.git_base import merge_base, text_at
from checks.typescript.check_engine_coverage.covered_lines import (
    REPORT,
    changed_percent,
    line_percent,
    take_covered_lines,
)
from checks.typescript.engine_files import COVERAGE_FLOOR, ENGINE

CHANGED_FLOOR = 90


def base_floor(base: str) -> float | None:
    text = text_at(base, COVERAGE_FLOOR)
    return float(json.loads(text)["floor"]) if text is not None else None


def main() -> int:
    if not COVERAGE_FLOOR.is_file():
        print(f"engine-coverage: {COVERAGE_FLOOR} is missing. Restore it from the default branch.")
        return 1
    if not REPORT.is_file():
        print(f"engine-coverage: no fresh {REPORT}. Run `npm --prefix {ENGINE} test` first.")
        return 1
    committed = json.loads(COVERAGE_FLOOR.read_text(encoding="utf-8"))
    floor = float(committed["floor"])
    composition_roots = set(committed["composition_roots"])
    base = merge_base()
    previous = base_floor(base)
    if previous is not None and not floor >= previous:
        print(
            f"engine-coverage: {COVERAGE_FLOOR} says {floor:.2f}%, but {base} has {previous:.2f}%. "
            "The floor can't be lowered; restore it."
        )
        return 1
    covered = take_covered_lines()
    percent = line_percent(covered, composition_roots)
    if percent < floor:
        print(
            f"engine-coverage: line coverage is {percent:.2f}%, below the floor "
            f"{floor:.2f}% in {COVERAGE_FLOOR}. Cover the change with scenarios."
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
