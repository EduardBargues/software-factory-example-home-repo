import json
from pathlib import Path

from checks.typescript.check_engine_coverage import main
from tests.dsl import Outcome, Scenario

ENGINE = Path("sandcastle")
BASELINE = ENGINE / "coverage-baseline.json"
REPORT = ENGINE / "coverage.lcov"


def baseline_text(percent: float, composition_roots: list[str]) -> str:
    payload = {"line_percent": percent, "composition_roots": composition_roots}
    return json.dumps(payload, indent=2) + "\n"


class _Given:
    def an_engine(
        self,
        scenario: Scenario,
        *,
        lines: dict[str, int],
        baseline: float,
        composition_roots: list[str] | None = None,
    ) -> None:
        scenario.write({str(ENGINE / name): "x;\n" * count for name, count in lines.items()})
        scenario.write({str(BASELINE): baseline_text(baseline, composition_roots or [])})
        scenario.commit()

    def a_test_run_covering(
        self, scenario: Scenario, *, covered: dict[str, tuple[int, int]]
    ) -> None:
        records = [
            f"TN:\nSF:{name}\nDA:1,1\nLH:{hit}\nLF:{total}\nend_of_record\n"
            for name, (hit, total) in covered.items()
        ]
        scenario.write({str(REPORT): "".join(records)})

    def a_staged_baseline(self, scenario: Scenario, *, percent: float) -> None:
        scenario.write({str(BASELINE): baseline_text(percent, [])})
        scenario.git("add", "-A")

    def a_baseline_written_without_spaces(self, scenario: Scenario, *, percent: float) -> None:
        payload = {"line_percent": percent, "composition_roots": []}
        scenario.write({str(BASELINE): json.dumps(payload, separators=(",", ":"))})
        scenario.commit()

    def a_deleted_baseline(self, scenario: Scenario) -> None:
        scenario.git("rm", "-q", str(BASELINE))

    def a_feature_branch_with_the_baseline(self, scenario: Scenario, *, percent: float) -> None:
        clone = scenario.tmp_path / "clone"
        scenario.git("clone", "-q", str(Path.cwd()), str(clone))
        scenario.monkeypatch.chdir(clone)
        scenario.git("checkout", "-q", "-b", "feature")
        scenario.write({str(BASELINE): baseline_text(percent, [])})
        scenario.commit()


class _When:
    def the_check_runs(self, scenario: Scenario) -> None:
        code = main()
        scenario.outcome = Outcome(code, scenario.capsys.readouterr().out)

    def the_check_runs_in_ci(self, scenario: Scenario) -> None:
        scenario.monkeypatch.setenv("CI", "true")
        self.the_check_runs(scenario)


class _Then:
    def it_passed(self, scenario: Scenario) -> None:
        assert scenario.outcome == Outcome(0, ""), scenario.outcome.output

    def it_failed(self, scenario: Scenario, *, saying: list[str]) -> None:
        assert scenario.outcome.code == 1, scenario.outcome.output
        for text in saying:
            assert text in scenario.outcome.output, scenario.outcome.output

    def the_baseline_was(
        self, scenario: Scenario, *, percent: float, composition_roots: list[str] | None = None
    ) -> None:
        text = BASELINE.read_text(encoding="utf-8")
        assert text == baseline_text(percent, composition_roots or [])

    def the_baseline_text_was(self, scenario: Scenario, text: str) -> None:
        assert BASELINE.read_text(encoding="utf-8") == text


given = _Given()
when = _When()
then = _Then()
