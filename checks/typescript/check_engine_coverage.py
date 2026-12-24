import json
import os
import re
from pathlib import Path

from checks.common.check_comments import base_ref, git

ENGINE = Path("sandcastle")
BASELINE = ENGINE / "coverage-baseline.json"
REPORT = ENGINE / "coverage.lcov"
PERCENT = re.compile(r'(?<="line_percent": )[\d.]+')
TEST_CODE = re.compile(r"(^|/)tests/|\.test\.ts$|(^|[/-])dsl\.ts$")


def engine_files() -> list[str]:
    listed = git("ls-files", "-z", "--", f"{ENGINE}/*.ts").stdout.split("\0")
    names = [
        Path(path).relative_to(ENGINE).as_posix()
        for path in listed
        if path and Path(path).is_file()
    ]
    return [name for name in names if not TEST_CODE.search(name)]


def covered_lines() -> dict[str, int]:
    covered: dict[str, int] = {}
    source = ""
    for line in REPORT.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition(":")
        if key == "SF":
            source = value
        elif key == "LH":
            covered[source] = int(value)
    return covered


def line_percent(composition_roots: set[str]) -> float:
    covered = covered_lines()
    files = [name for name in engine_files() if name not in composition_roots]
    total = sum(len((ENGINE / name).read_bytes().splitlines()) for name in files)
    return sum(covered.get(name, 0) for name in files) * 10_000 // total / 100


def base_percent(base: str) -> float | None:
    shown = git("show", f"{base}:./{BASELINE}")
    return float(json.loads(shown.stdout)["line_percent"]) if shown.returncode == 0 else None


def main() -> int:
    if not BASELINE.is_file():
        print(f"engine-coverage: {BASELINE} is missing. Restore it from the default branch.")
        return 1
    if not REPORT.is_file():
        print(f"engine-coverage: no {REPORT}. Run `npm --prefix {ENGINE} test` first.")
        return 1
    text = BASELINE.read_text(encoding="utf-8")
    committed = json.loads(text)
    baseline = float(committed["line_percent"])
    base = base_ref()
    previous = base_percent(base)
    if previous is not None and baseline < previous:
        print(
            f"engine-coverage: {BASELINE} says {baseline:.2f}%, but {base} has {previous:.2f}%. "
            "The baseline may only rise; restore it."
        )
        return 1
    percent = line_percent(set(committed["composition_roots"]))
    if percent < baseline:
        print(
            f"engine-coverage: line coverage is {percent:.2f}%, below the baseline "
            f"{baseline:.2f}% in {BASELINE}. Cover the change with scenarios; "
            "the baseline may only rise."
        )
        return 1
    if percent > baseline and not os.environ.get("CI"):
        BASELINE.write_text(PERCENT.sub(str(percent), text), encoding="utf-8")
        print(
            f"engine-coverage: raised {BASELINE} {baseline:.2f}% -> {percent:.2f}%. "
            "Stage it and commit again."
        )
        return 1
    return 0
