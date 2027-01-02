import pytest

from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario

SHA = "11d5960a326750d5838078e36cf38b85af677262"

CASES = [
    ("a short sha is no pin", f"- uses: a/b@{SHA[:7]} # v4\n"),
    ("a four-part version is no version comment", f"- uses: a/b@{SHA} # v1.2.3.4\n"),
]


@pytest.mark.parametrize(
    "text",
    [case[1] for case in CASES],
    ids=[case[0] for case in CASES],
)
def test_when_a_uses_line_falls_short_of_a_versioned_sha_pin(scenario: Scenario, text: str) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={"w.yml": text})
    when.the_check_runs(scenario)
    then.the_comments_were_on(scenario, path="w.yml", lines=[1])
