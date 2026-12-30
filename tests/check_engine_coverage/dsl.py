import json
from pathlib import Path

from checks.typescript.check_engine_coverage.interface import main
from tests.workdir import Outcome, Scenario, ThenOutcome

ENGINE = Path("sandcastle")
COVERAGE_FLOOR = ENGINE / "coverage-floor.json"
REPORT = ENGINE / "coverage.lcov"


def floor_text(floor: float, composition_roots: list[str]) -> str:
    payload = {"floor": floor, "composition_roots": composition_roots}
    return json.dumps(payload, indent=2) + "\n"


class _Given:
    def an_engine(
        self,
        scenario: Scenario,
        *,
        lines: dict[str, int],
        floor: float,
        composition_roots: list[str] | None = None,
    ) -> None:
        self.a_change_that_writes(scenario, lines=lines)
        scenario.write({str(COVERAGE_FLOOR): floor_text(floor, composition_roots or [])})
        scenario.commit()

    def a_change_that_writes(self, scenario: Scenario, *, lines: dict[str, int]) -> None:
        scenario.write({str(ENGINE / name): "x;\n" * count for name, count in lines.items()})

    def a_committed_change_on_a_feature_branch(
        self, scenario: Scenario, *, lines: dict[str, int]
    ) -> None:
        scenario.start_feature_branch_in_a_clone()
        self.a_change_that_writes(scenario, lines=lines)
        scenario.commit()

    def a_change_that_deletes(self, scenario: Scenario, *names: str) -> None:
        for name in names:
            scenario.git("rm", "-q", str(ENGINE / name))

    def a_test_run_covering(
        self, scenario: Scenario, *, covered: dict[str, tuple[int, int]]
    ) -> None:
        records = []
        for name, (hit, total) in covered.items():
            lines = "".join(f"DA:{line},{int(line <= hit)}\n" for line in range(1, total + 1))
            records.append(f"TN:\nSF:{name}\n{lines}LH:{hit}\nLF:{total}\nend_of_record\n")
        scenario.write({str(REPORT): "".join(records)})

    def a_staged_floor(self, scenario: Scenario, *, floor: float) -> None:
        scenario.write({str(COVERAGE_FLOOR): floor_text(floor, [])})
        scenario.git("add", "-A")

    def an_engine_with_a_rising_baseline(
        self, scenario: Scenario, *, lines: dict[str, int]
    ) -> None:
        self.a_change_that_writes(scenario, lines=lines)
        payload = {"line_percent": 99.95, "composition_roots": []}
        scenario.write({str(ENGINE / "coverage-baseline.json"): json.dumps(payload)})
        scenario.commit()

    def a_floor_that_replaces_the_baseline(self, scenario: Scenario, *, floor: float) -> None:
        scenario.git("rm", "-q", str(ENGINE / "coverage-baseline.json"))
        self.a_staged_floor(scenario, floor=floor)

    def a_deleted_floor(self, scenario: Scenario) -> None:
        scenario.git("rm", "-q", str(COVERAGE_FLOOR))

    def a_feature_branch_with_the_floor(self, scenario: Scenario, *, floor: float) -> None:
        scenario.start_feature_branch_in_a_clone()
        scenario.write({str(COVERAGE_FLOOR): floor_text(floor, [])})
        scenario.commit()


class _When:
    def the_check_runs(self, scenario: Scenario) -> None:
        code = main()
        scenario.outcome = Outcome(code, scenario.capsys.readouterr().out)


class _Then(ThenOutcome):
    def the_floor_was(self, scenario: Scenario, *, floor: float) -> None:
        assert COVERAGE_FLOOR.read_text(encoding="utf-8") == floor_text(floor, [])


given = _Given()
when = _When()
then = _Then()
