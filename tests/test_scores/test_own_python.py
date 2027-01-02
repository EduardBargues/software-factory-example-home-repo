import subprocess
import sys

from tests.test_scores.dsl import given, then, when
from tests.workdir import Scenario


def test_the_tests_run_with_the_repos_own_python(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    subprocess.run([sys.executable, "-m", "venv", "--without-pip", ".venv"], check=True)
    printed = when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        printed,
        [],
        saying=["coverage is blank: the tests already fail", "No module named pytest"],
        code=1,
    )
