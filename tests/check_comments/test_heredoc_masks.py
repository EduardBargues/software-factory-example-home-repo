import pytest

from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario


@pytest.mark.parametrize(
    ("source", "comments"),
    [
        ('echo "x"<<A 3<<B\nB\n# not\nA\n# not\nB\n# real\n', 1),
        ("echo hi # <<EOF\n# real\n", 2),
        ("cat <<EOF\n\tEOF\n# not\nEOF\n# real\n", 1),
        ("cat <<-EOF\n  EOF\n# not\nEOF\n# real\n", 1),
        ("cat <<-EOF\nXEOF\n# not\nEOF\n# real\n", 1),
        ("cat <<-EOF\n\t\tEOF\n# real\n", 1),
        ('<<"END" cat\n# not\nEND\n', 0),
        ("cat<<E#x\nE#x\n", 0),
        ("f <<A <<B # real\nA\nB\n", 1),
        ("cat <<<word\n# real\n", 1),
        ("cat <<\\EOF\n# not\nEOF\n# real\n", 1),
    ],
)
def test_only_comments_outside_heredoc_bodies_count(
    scenario: Scenario, source: str, comments: int
) -> None:
    given.a_repo_with(scenario, files={"a.sh": source})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.sh": comments} if comments else {})
