import json
import sys
from pathlib import Path

from checks.python.mutation_run.interface import (
    Failed,
    Graded,
    NothingToGrade,
    Scope,
    main,
    mutation_run,
)
from tests.workdir import Outcome, Scenario

Result = Graded | NothingToGrade | Failed

PRICE = Path("src/shop/price.py")
STOCK = Path("src/shop/stock.py")
PYPROJECT = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]

[tool.pytest.ini_options]
addopts = "--cov=shop"

[tool.coverage.report]
fail_under = 90
"""
IGNORES = ".venv/\n.coverage\n.pytest_cache/\n__pycache__/\n"
TOTAL = "def total(price: int) -> int:\n    return price + 5\n"
REFUND = "def refund(price: int) -> int:\n    return price - 21\n"


def working_tree() -> dict[str, str]:
    return {
        str(path): path.read_text(encoding="utf-8")
        for path in sorted(Path().rglob("*"))
        if path.is_file() and path.parts[0] != ".git"
    }


def remembered(scenario: Scenario) -> Path:
    return scenario.tmp_path / "working-tree-before.json"


def remember_working_tree(scenario: Scenario) -> None:
    remembered(scenario).write_text(json.dumps(working_tree()), encoding="utf-8")


class _Given:
    def a_changed_line_no_test_checks(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="total(100)")
        self._tax_is_added()
        scenario.commit()

    def a_changed_line_every_test_checks(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="assert total(100) == 121")
        self._tax_is_added()
        scenario.commit()

    def a_changed_line_some_tests_check(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="assert total(100) > 100")
        self._tax_is_added()
        scenario.commit()

    def a_changed_line_no_test_runs(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="assert total(100) == 105")
        PRICE.write_text(f"{TOTAL}\n\n{REFUND}", encoding="utf-8")
        scenario.commit()

    def a_changed_file_no_test_runs(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="assert total")
        self._tax_is_added()
        scenario.commit()

    def an_unchanged_line_no_test_checks(self, scenario: Scenario) -> None:
        self._a_shop(
            scenario,
            price=f"{TOTAL}\n\n{REFUND}",
            test="assert total(100) == 105\n    refund(100)",
        )

    def a_changed_line_beside_an_unchanged_one_no_test_checks(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(
            scenario,
            price=f"{TOTAL}\n\n{REFUND}",
            test="assert total(100) == 121\n    refund(100)",
        )
        self._tax_is_added()
        scenario.commit()

    def an_uncommitted_line_no_test_checks(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="total(100)")
        self._tax_is_added()

    def an_untracked_file_no_test_runs(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="assert total(100) == 105")
        scenario.write({str(STOCK): REFUND})

    def the_repo_has_its_own_python(self, scenario: Scenario) -> None:
        python = Path(".venv/bin/python")
        used = scenario.tmp_path / "own-python-used"
        scenario.write({str(python): f'#!/bin/sh\ntouch "{used}"\nexec "{sys.executable}" "$@"\n'})
        python.chmod(0o755)

    def no_python_change(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="total(100)")
        scenario.write({"README.md": "A shop.\n"})
        scenario.commit()

    def a_change_nothing_can_break(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="total(100)")
        PRICE.write_text(f"{TOTAL}\n\nTAX = 21\n", encoding="utf-8")
        scenario.commit()

    def a_change_in_a_file_left_out_of_coverage(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(
            scenario,
            settings=f'{PYPROJECT}\n[tool.coverage.run]\nomit = ["{PRICE}"]\n',
            test="total(100)",
        )
        self._tax_is_added()
        scenario.commit()

    def tests_that_already_fail(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(scenario, test="assert total(100) == 5")
        self._tax_is_added()
        scenario.commit()

    def no_base_commit(self, scenario: Scenario) -> None:
        self._a_shop(scenario, test="assert total(100) == 105")

    def mutmut_fails(self, scenario: Scenario) -> None:
        self._a_shop_on_a_branch(
            scenario,
            settings=PYPROJECT.replace("addopts", 'pythonpath = ["src/shop"]\naddopts'),
            module="price",
            test="total(100)",
        )
        self._tax_is_added()
        scenario.commit()

    def _tax_is_added(self) -> None:
        text = PRICE.read_text(encoding="utf-8")
        PRICE.write_text(
            text.replace("return price + 5\n", "return price + 21\n", 1), encoding="utf-8"
        )

    def _a_shop_on_a_branch(
        self,
        scenario: Scenario,
        *,
        test: str,
        price: str = TOTAL,
        settings: str = PYPROJECT,
        module: str = "shop.price",
    ) -> None:
        self._a_shop(scenario, test=test, price=price, settings=settings, module=module)
        scenario.start_feature_branch_in_a_clone()

    def _a_shop(
        self,
        scenario: Scenario,
        *,
        test: str,
        price: str = TOTAL,
        settings: str = PYPROJECT,
        module: str = "shop.price",
    ) -> None:
        scenario.write(
            {
                ".gitignore": IGNORES,
                "pyproject.toml": settings,
                "src/shop/__init__.py": "",
                str(PRICE): price,
                "tests/__init__.py": "",
                "tests/test_price.py": (
                    f"from {module} import *\n\n\ndef test_price() -> None:\n    {test}\n"
                ),
            }
        )
        scenario.commit()


class _When:
    def the_changes_are_graded(self, scenario: Scenario) -> Result:
        return self._graded_from_another_directory(scenario, "changes")

    def the_whole_repo_is_graded(self, scenario: Scenario) -> Result:
        return self._graded_from_another_directory(scenario, "all")

    def _graded_from_another_directory(self, scenario: Scenario, scope: Scope) -> Result:
        remember_working_tree(scenario)
        repo = Path.cwd()
        scenario.monkeypatch.chdir(scenario.tmp_path)
        result = mutation_run(repo, scope)
        scenario.monkeypatch.chdir(repo)
        return result

    def the_command_runs(self, scenario: Scenario, *args: str) -> None:
        scenario.run(main, list(args))


class _Then:
    def it_listed_the_changed_line_as_a_survivor(self, result: Result) -> None:
        self._it_listed(result, PRICE, 2, reached=True, broken="+    return price - 21")

    def it_listed_the_added_function_as_run_by_no_test(self, result: Result) -> None:
        self._it_listed(result, PRICE, 6, reached=False, broken="+    return price + 21")

    def it_listed_the_changed_line_as_run_by_no_test(self, result: Result) -> None:
        self._it_listed(result, PRICE, 2, reached=False, broken="+    return price - 21")

    def it_listed_the_untracked_line_as_run_by_no_test(self, result: Result) -> None:
        self._it_listed(result, STOCK, 2, reached=False, broken="+    return price + 21")

    def it_listed_the_unchanged_line_as_a_survivor(self, result: Result) -> None:
        self._it_listed(result, PRICE, 6, reached=True, broken="+    return price + 21")

    def it_used_the_python_of_the_repo(self, scenario: Scenario) -> None:
        assert (scenario.tmp_path / "own-python-used").exists()

    def every_mutant_was_caught(self, result: Result) -> None:
        assert isinstance(result, Graded), result
        assert result.caught > 0
        assert result.survivors == ()

    def there_was_nothing_to_grade(self, result: Result, *, because: str) -> None:
        assert result == NothingToGrade(because)

    def it_failed_with_the_test_output(self, result: Result) -> None:
        self._it_failed(result, "the tests already fail", output="assert total(100) == 5")

    def it_failed_for_lack_of_a_base_commit(self, result: Result) -> None:
        self._it_failed(result, "no base commit to compare the changes with", output="")

    def it_failed_with_the_error_from_mutmut(self, result: Result) -> None:
        self._it_failed(result, "mutmut failed", output="none match any mutant key")

    def _it_listed(
        self, result: Result, file: Path, line: int, *, reached: bool, broken: str
    ) -> None:
        assert isinstance(result, Graded), result
        found = {(survivor.file, survivor.line, survivor.reached) for survivor in result.survivors}
        assert found == {(file, line, reached)}
        assert broken in "\n".join(survivor.diff for survivor in result.survivors)

    def _it_failed(self, result: Result, reason: str, *, output: str) -> None:
        assert isinstance(result, Failed), result
        assert result.reason == reason
        assert output in result.output

    def it_printed(self, scenario: Scenario, output: str) -> None:
        assert scenario.outcome == Outcome(0, output), scenario.outcome.output

    def it_exited_with_an_error(self, scenario: Scenario, *, saying: list[str]) -> None:
        assert scenario.outcome.code == 1
        for text in saying:
            assert text in scenario.outcome.output

    def the_working_tree_was_unchanged(self, scenario: Scenario) -> None:
        assert working_tree() == json.loads(remembered(scenario).read_text(encoding="utf-8"))


given = _Given()
when = _When()
then = _Then()
