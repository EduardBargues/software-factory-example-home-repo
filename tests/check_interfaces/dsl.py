from checks.python.check_interfaces.interface import main
from tests.workdir import Outcome, Scenario, ThenOutcome


class _Given:
    def a_repo(self, scenario: Scenario, *, files: dict[str, str]) -> None:
        scenario.write(files)
        scenario.git("add", "-A")

    def two_deep_modules(self, scenario: Scenario, *, package: str = "pkg") -> None:
        dotted = package.removeprefix("src/").replace("/", ".")
        self.a_repo(
            scenario,
            files={
                f"{package}/{module}/{name}": text
                for module in ("orders", "billing")
                for name, text in {
                    "__init__.py": "",
                    "interface.py": f"from {dotted}.{module}.rules import run\n",
                    "rules.py": "def run() -> None: ...\n",
                }.items()
            },
        )


class _When:
    def the_check_runs(self, scenario: Scenario) -> None:
        code = main()
        scenario.outcome = Outcome(code, scenario.capsys.readouterr().out)


class _Then(ThenOutcome):
    def it_reported_only(self, scenario: Scenario, *lines: str) -> None:
        expected = Outcome(1, "".join(f"{line}\n" for line in lines))
        assert scenario.outcome == expected, scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
