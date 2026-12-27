from pathlib import Path

from checks.python.test_scores.interface import main
from tests.workdir import Outcome, Scenario

PYPROJECT = Path("pyproject.toml")
PRICE = Path("src/shop/price.py")
SETTINGS = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]

[tool.pytest.ini_options]
addopts = "--cov=shop"

[tool.coverage.report]
fail_under = 60
"""
IGNORES = ".coverage\n.pytest_cache/\n__pycache__/\n"
TOTAL = "def total(price: int) -> int:\n    return price + 5\n"
REFUND = "def refund(price: int) -> int:\n    return price - 21\n"


class _Given:
    def a_merged_change_its_tests_check(self, scenario: Scenario) -> None:
        self._a_shop(scenario)
        self._tax_is_merged(scenario)

    def a_merged_change_without_code(self, scenario: Scenario) -> None:
        self._a_shop(scenario, total=105)
        scenario.write({"README.md": "A shop.\n"})
        scenario.commit()

    def a_merged_change_that_breaks_a_test(self, scenario: Scenario) -> None:
        self._a_shop(scenario, total=105)
        self._tax_is_merged(scenario)

    def coverage_is_below_the_floor(self, scenario: Scenario) -> None:
        self._settings_say(scenario, "fail_under = 60", "fail_under = 90")

    def coverage_is_not_measured(self, scenario: Scenario) -> None:
        self._settings_say(scenario, 'addopts = "--cov=shop"', "")

    def _settings_say(self, scenario: Scenario, old: str, new: str) -> None:
        settings = PYPROJECT.read_text(encoding="utf-8")
        scenario.write({str(PYPROJECT): settings.replace(old, new)})

    def _tax_is_merged(self, scenario: Scenario) -> None:
        price = PRICE.read_text(encoding="utf-8")
        scenario.write({str(PRICE): price.replace("price + 5", "price + 21")})
        scenario.commit()

    def _a_shop(self, scenario: Scenario, *, total: int = 121) -> None:
        scenario.write(
            {
                ".gitignore": IGNORES,
                str(PYPROJECT): SETTINGS,
                "src/shop/__init__.py": "",
                str(PRICE): f"{TOTAL}\n\n{REFUND}",
                "tests/__init__.py": "",
                "tests/test_price.py": (
                    "from shop.price import total\n\n\n"
                    f"def test_price() -> None:\n    assert total(100) == {total}\n"
                ),
            }
        )
        scenario.monkeypatch.setenv("PYTHONPATH", "src")
        scenario.commit()


class _When:
    def the_tests_are_scored(self, scenario: Scenario, *, since: str = "HEAD^") -> None:
        scenario.run(main, [since])


class _Then:
    def the_scores_were(self, scenario: Scenario, scores: list[str]) -> None:
        assert scenario.outcome == Outcome(0, "".join(f"{score}\n" for score in scores))

    def only_these_scores_were_given(
        self, scenario: Scenario, scores: list[str], *, saying: list[str], code: int
    ) -> None:
        lines = scenario.outcome.output.splitlines()
        assert lines[: len(scores)] == scores, scenario.outcome.output
        assert not [line for line in lines[len(scores) :] if "=" in line.split(" ")[0]]
        assert scenario.outcome.code == code
        for text in saying:
            assert text in scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
