import pytest

from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario

CASES = [
    ("a run block that ends the file holds no comments", "# real\nrun: |\n", [1]),
    (
        "a block with no body does not hide the blocks after it",
        "run: |\nx: 1\nrun: |\n  # real\n",
        [4],
    ),
    (
        "a run block is read as shell",
        'run: |\n  [[ "$first" =~ ^(#{1,6}[[:space:]]*)?Request ]] && echo ok\n  # real\n',
        [3],
    ),
    (
        "a line shaped like an opener inside a block opens no second block",
        "run: |\n  cat <<EOF\n  run: |\n    # not\n  EOF\n  # real\n",
        [6],
    ),
    ("blank lines do not end a block", "run: |\n\n  echo\n\n  # real\n", [5]),
    ("an opener may carry a comment", "run: | # one\n  # two\n", [1, 2]),
    ("an opener may carry indentation and chomping indicators", "run: |2-\n  # real\n", [2]),
]


@pytest.mark.parametrize(
    ("text", "lines"),
    [case[1:] for case in CASES],
    ids=[case[0] for case in CASES],
)
def test_when_a_workflow_is_scanned(scenario: Scenario, text: str, lines: list[int]) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={"a.yml": text})
    when.the_check_runs(scenario)
    then.the_comments_were_on(scenario, path="a.yml", lines=lines)
