import json
from pathlib import Path

from checks.typescript.check_engine_interfaces.interface import main
from tests.workdir import Outcome, Scenario, ThenOutcome

ENGINE = Path("sandcastle")
CODE = "export const run = () => 1;\n"
FILES = {
    "interface.ts": 'export { run } from "./use-cases/retro/retro.ts";\n',
    "use-cases/retro/retro.ts": CODE,
    "use-cases/retro/file.ts": CODE,
    "use-cases/explore/explore.ts": CODE,
    "adapters/github.ts": CODE,
    "adapters/claude.ts": CODE,
    "common/settings.ts": CODE,
    "tests/fakes/github.ts": CODE,
    "task-skills/interface.ts": 'export { run } from "./task-skills.ts";\n',
    "task-skills/task-skills.ts": CODE,
    "poll.ts": CODE,
}


class _Given:
    def an_engine(self, scenario: Scenario, *, files: dict[str, str]) -> None:
        self.only_these_engine_files(scenario, files=FILES | files)

    def only_these_engine_files(
        self,
        scenario: Scenario,
        *,
        files: dict[str, str],
        composition_roots: list[str] | None = None,
    ) -> None:
        baseline = {"line_percent": 0, "composition_roots": composition_roots or []}
        scenario.write({str(ENGINE / "coverage-baseline.json"): json.dumps(baseline)})
        scenario.write({str(ENGINE / name): text for name, text in files.items()})
        scenario.git("add", "-A")


class _When:
    def the_check_runs(self, scenario: Scenario) -> None:
        code = main()
        scenario.outcome = Outcome(code, scenario.capsys.readouterr().out)


class _Then(ThenOutcome):
    def it_reported_only(self, scenario: Scenario, *lines: str) -> None:
        expected = Outcome(1, "".join(f"sandcastle/{line}\n" for line in lines))
        assert scenario.outcome == expected, scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
