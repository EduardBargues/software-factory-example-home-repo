from pathlib import Path

from checks.python.mutation_run.interface import Graded, NoEarlierScore, mutation_run
from tests.mutation_run.dsl import PRICE, PYPROJECT, TOTAL, given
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
