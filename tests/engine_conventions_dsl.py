import json
from pathlib import Path

from checks.typescript.check_engine_test_conventions import main
from tests.dsl import Outcome, Scenario

ENGINE = Path("sandcastle")
RATCHET_LIST = ENGINE / "unmigrated-tests.json"


def ratchet_text(files: list[str]) -> str:
    return json.dumps({"files": files}, indent=2) + "\n"


class _Given:
    def an_engine(
        self,
        scenario: Scenario,
        *,
        files: dict[str, str],
        seams: list[str],
        unmigrated: list[str] | None = None,
    ) -> None:
        self.declared_seams(scenario, seams=seams)
        scenario.write({str(ENGINE / name): text for name, text in files.items()})
        scenario.write({str(RATCHET_LIST): ratchet_text(unmigrated or [])})
        scenario.commit()

    def declared_seams(self, scenario: Scenario, *, seams: object) -> None:
        config = f"[tool.check-engine-test-conventions]\nseams = {json.dumps(seams)}\n"
        scenario.write({"pyproject.toml": config})

    def an_engine_without_a_ratchet_list(
        self, scenario: Scenario, *, files: dict[str, str]
    ) -> None:
        self.an_engine(scenario, files=files, seams=[])
        scenario.git("rm", "-q", str(RATCHET_LIST))
        scenario.git("commit", "-q", "-m", "change")

    def a_staged_file(self, scenario: Scenario, *, path: str, text: str) -> None:
        scenario.write({str(ENGINE / path): text})
        scenario.git("add", "-A")

    def a_staged_deletion(self, scenario: Scenario, *, path: str) -> None:
        scenario.git("rm", "-q", str(ENGINE / path))

    def a_staged_ratchet_list(self, scenario: Scenario, *, files: list[str]) -> None:
        scenario.write({str(RATCHET_LIST): ratchet_text(files)})
        scenario.git("add", "-A")

    def a_ratchet_list_reading(self, scenario: Scenario, *, text: str) -> None:
        scenario.write({str(RATCHET_LIST): text})
        scenario.git("add", "-A")

    def a_deleted_ratchet_list(self, scenario: Scenario) -> None:
        scenario.git("rm", "-q", str(RATCHET_LIST))

    def a_feature_branch_with_the_ratchet_list(
        self, scenario: Scenario, *, files: list[str]
    ) -> None:
        scenario.start_feature_branch_in_a_clone()
        scenario.write({str(RATCHET_LIST): ratchet_text(files)})
        scenario.commit()


class _When:
    def the_check_runs(self, scenario: Scenario) -> None:
        code = main()
        scenario.outcome = Outcome(code, scenario.capsys.readouterr().out)


class _Then:
    def it_passed(self, scenario: Scenario) -> None:
        assert scenario.outcome == Outcome(0, ""), scenario.outcome.output

    def it_failed(self, scenario: Scenario, *, saying: list[str]) -> None:
        assert scenario.outcome.code == 1, scenario.outcome.output
        for text in saying:
            assert text in scenario.outcome.output, scenario.outcome.output

    def it_reported_only(self, scenario: Scenario, *, line: str) -> None:
        assert scenario.outcome == Outcome(1, line + "\n"), scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
