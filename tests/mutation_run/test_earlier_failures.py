from pathlib import Path

from checks.python.mutation_run.interface import Graded, NoEarlierScore, Score, mutation_run
from tests.mutation_run.dsl import PRICE, PYPROJECT, STOCK, TOTAL, given, then, traced
from tests.workdir import Scenario


def test_unreadable_earlier_settings_name_the_error(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    Path("pyproject.toml").write_text("[tool\n", encoding="utf-8")
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    scenario.write({"pyproject.toml": PYPROJECT, str(PRICE): TOTAL.replace("5", "21")})
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)

    result = mutation_run(repo, "files")

    assert isinstance(result, Graded), result
    [file] = result.files
    assert isinstance(file.before, NoEarlierScore)
    assert file.before.output.startswith("TOMLDecodeError: ")


def test_the_earlier_grading_breaks_only_the_graded_files(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.write(
        {
            str(STOCK): (
                "import os\n\n\ndef trace() -> None:\n"
                '    if os.environ.get("NEVER_SET") == "set":\n'
                f'        open("{traced(scenario)}", "w").close()\n'
            ),
            "tests/test_stock.py": (
                "from shop.stock import trace\n\n\ndef test_trace() -> None:\n    trace()\n"
            ),
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    scenario.write({str(PRICE): TOTAL.replace("5", "21")})
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)

    result = mutation_run(repo, "files")

    assert isinstance(result, Graded), result
    [file] = result.files
    assert file.before == Score(0, 2)
    then.no_mutant_of_an_unchanged_line_ran(scenario)
