import pytest

from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario


@pytest.mark.parametrize(
    ("line", "comments"),
    [
        ("[[ $x =~ a#b ]]", 0),
        ("[[ $x =~ #b ]]", 1),
        ("[[ $x =~   a#b ]]", 0),
        ("[[ $x =~\ta#b ]]", 0),
        ('[[ $x =~ "a b"#c ]]', 0),
        ("[[ $x =~ 'a b'#c ]]", 0),
        ('[[ $x =~ "a"b ]] # real', 1),
        ("[[ $x =~ a\\ b#c ]]", 0),
        ("[[ $x =~ (a b)#c ]]", 0),
        ("[[ $x =~ ((a) b)#c ]]", 0),
        ("[[ $x =~ a) #b ]]", 1),
        ("[[ $x =~ a ]] # real", 1),
        ("[[ $x =~ a#b ]] && [[ $y =~ c#d ]] # real", 1),
        ('[[ "=" =~ a#b ]]', 0),
        ('echo "=~ a" # real', 1),
        ("x=1 # =~ a#b", 1),
        ("[[ $x =~ a#b", 0),
        ("[[ $x =~ (a #b) ]]", 0),
        ("[[ $x =~(a #b) ]]", 0),
        ("[[ $x =~ (#b) ]]", 0),
        ("[[ $x =~ a\\ #b ]]", 0),
        ("[[ $x =~ a\\  #b ]]", 1),
        ("[[ $x =~ Xa ]] # real", 1),
        ('[[ $x =~ "a" (c #d) ]]', 1),
        ("\\=~ (a #b)", 1),
        ("[[ $x =~", 0),
        ("[[ $x =~   ", 0),
        ('[[ $x =~ "a #b ]]', 0),
        ("[[ $x =~ 'a'b' #c ]]", 0),
        ("[[ $x =~ '' #a ]]", 1),
        ("[[ $x =~ '#a' ]]", 0),
        ("[[ $x =~ a#b ]] && [[ $y =~ (c #d) ]]", 0),
    ],
)
def test_a_hash_is_a_comment_only_outside_a_regex_operand(
    scenario: Scenario, line: str, comments: int
) -> None:
    given.a_repo_with(scenario, files={"a.sh": f"{line}\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.sh": comments} if comments else {})


def test_a_regex_operand_ends_with_its_line(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.sh": "[[ $x =~ $'\\'' ]]\n# it's real\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.sh": 1})


def test_a_crlf_line_ending_in_the_match_operator_keeps_later_comments_on_their_lines(
    scenario: Scenario,
) -> None:
    given.a_repo_with_bytes(
        scenario,
        files={
            "a.sh": b"[[ $x =~\r\n# real\r\n",
            ".comment-baseline.json": b'{"files": {}}',
        },
    )
    when.the_check_runs(scenario)
    assert "a.sh:2  # real\n" in scenario.outcome.output
