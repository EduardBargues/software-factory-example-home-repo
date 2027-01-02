import json
from pathlib import Path

import pytest

from checks.common.check_comments.interface import main
from tests.check_comments.dsl import given, run_check, then, when
from tests.workdir import Outcome, Scenario

COMMENTED = {"a.py": "# one\n# two\nvalue = 1\n", "clean.py": "value = 2\n"}


def test_adopting_the_ban_reports_what_it_wrote(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files=COMMENTED)
    when.the_ban_is_adopted(scenario)
    assert scenario.outcome == Outcome(
        0, "comment-check: wrote .comment-baseline.json with 2 comments in 1 files.\n"
    )


def test_the_baseline_can_live_elsewhere(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files=COMMENTED)
    run_check(scenario, "--baseline", "comments.json", "--init")
    scenario.git("add", "-A")
    run_check(scenario, "--baseline", "comments.json")
    then.it_passed(scenario)
    assert json.loads(Path("comments.json").read_text(encoding="utf-8")) == {"files": {"a.py": 2}}


def test_an_unknown_argument_is_refused_naming_the_check(
    capsys: pytest.CaptureFixture[str],
) -> None:
    with pytest.raises(SystemExit):
        main(["--lint"])

    assert "check-comments: error: unrecognized arguments: --lint" in capsys.readouterr().err


@pytest.mark.parametrize("ci", ["0", "false", "False"])
def test_a_ci_variable_that_says_no_is_a_local_run(scenario: Scenario, ci: str) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_committed_edit(scenario, path="a.py", text="# one\nvalue = 1\n")
    scenario.monkeypatch.setenv("CI", ci)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["comment-check: lowered .comment-baseline.json."])


def test_a_file_that_is_not_utf8_is_named_with_the_reason(scenario: Scenario) -> None:
    given.a_repo_with_bytes(scenario, files={"a.sh": b"\xff\xfe# x\n"})
    when.the_ban_is_adopted(scenario)
    assert scenario.outcome == Outcome(
        1,
        "comment-check: cannot read a.sh: 'utf-8' codec can't decode byte 0xff in position 0:"
        " invalid start byte. Fix the file so it parses.\n",
    )


def test_a_comment_outside_python_is_listed_by_its_first_line(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="b.ts", text="/*\n  first\n  second\n*/\nlet x = 1;\n")
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["    NEW b.ts:1  /*\n\nHow to fix"])


def test_a_file_with_no_suffix_and_no_shebang_has_no_comments(scenario: Scenario) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={"LICENSE": "# not a comment\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_a_comment_the_lexer_leaves_blank_is_still_listed(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="a.tf", text="/* see /* */\n")
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["    NEW a.tf:1  \n    NEW a.tf:1  /* see /* */\n"])
