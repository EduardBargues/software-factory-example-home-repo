from pathlib import Path

from checks.typescript.check_engine_test_conventions.interface import main
from tests.workdir import Outcome, Scenario, ThenOutcome

ENGINE = Path("sandcastle")


class _Given:
    def an_engine(
        self,
        scenario: Scenario,
        *,
        files: dict[str, str],
        interfaces: list[str],
    ) -> None:
        scenario.write({str(ENGINE / interface): "export {};\n" for interface in interfaces})
        scenario.write({str(ENGINE / name): text for name, text in files.items()})
        scenario.commit()

    def a_staged_file(self, scenario: Scenario, *, path: str, text: str) -> None:
        scenario.write({str(ENGINE / path): text})
        scenario.git("add", "-A")

    def an_unstaged_file(self, scenario: Scenario, *, path: str) -> None:
        scenario.write({str(ENGINE / path): "export {};\n"})

    def a_staged_deletion(self, scenario: Scenario, *, path: str) -> None:
        scenario.git("rm", "-q", str(ENGINE / path))


class _When:
    def the_check_runs(self, scenario: Scenario) -> None:
        code = main()
        scenario.outcome = Outcome(code, scenario.capsys.readouterr().out)


class _Then(ThenOutcome):
    def it_reported_only(self, scenario: Scenario, *, line: str) -> None:
        assert scenario.outcome == Outcome(1, line + "\n"), scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
