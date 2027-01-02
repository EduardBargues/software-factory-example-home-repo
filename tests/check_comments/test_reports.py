from tests.check_comments.dsl import given, when
from tests.workdir import Outcome, Scenario

COMMENTED = {
    "a.py": "# one\n# two\nvalue = 1\n",
    "b.py": "# x\nvalue = 3\n",
    "clean.py": "value = 2\n",
}
HOW_TO_FIX = """

How to fix: code comments are banned, docstrings included (home repo ADR-0011).
There is no exception for WHY: comments. Decide what each comment is; the first match wins:
  Excuse           -> delete it, and file one `tech-debt` issue per underlying hack
  Decision record  -> move it to the first that fits:
      1. an ADR (hard to reverse, surprising without context, a real trade-off)
      2. the code or a test (a better name, a type, a test that pins the behaviour)
      3. the commit message or PR body
      4. nowhere: delete it
  Stale            -> delete it
  Tautology        -> delete it
Exempt tool directives (their own syntax only; any prose after them counts):
"""
LAST_RULE = "\nNever edit the baseline to make room: counts may only go down.\n"


def a_repo_with_two_new_comments(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="clean.py", text="value = 2  # added\n")
    given.a_staged_edit(scenario, path="b.py", text="# x\n# y\nvalue = 3\n")


def test_the_report_of_a_missing_baseline_says_how_to_adopt_the_ban(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files=COMMENTED)
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(
        1,
        "comment-check: no .comment-baseline.json. Adopt the ban with `/delete-comment adopt`,"
        " which runs this check with --init.\n",
    )


def test_a_baseline_written_in_raw_utf_8_still_allows_a_non_ascii_path(
    scenario: Scenario,
) -> None:
    given.a_repo_with_bytes(
        scenario,
        files={
            "é.py": b"# one\nvalue = 1\n",
            ".comment-baseline.json": '{"files": {"é.py": 1}}'.encode(),
        },
    )
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(0, "")


def test_the_report_of_a_raised_baseline_lists_each_raise_against_the_base(
    scenario: Scenario,
) -> None:
    a_repo_with_two_new_comments(scenario)
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 2, "b.py": 2, "clean.py": 1})
    when.the_check_runs(scenario)
    assert scenario.outcome.code == 1
    assert scenario.outcome.output.startswith(
        "comment-check: the baseline was raised. Counts may only go down.\n"
        "  b.py: baseline 2, but HEAD allows 1\n"
        "  clean.py: baseline 1, but HEAD allows 0" + HOW_TO_FIX
    )
    assert scenario.outcome.output.endswith(LAST_RULE)


def test_the_report_of_new_comments_lists_each_file_and_its_comments(scenario: Scenario) -> None:
    a_repo_with_two_new_comments(scenario)
    when.the_check_runs(scenario)
    assert scenario.outcome.code == 1
    assert scenario.outcome.output.startswith(
        "comment-check: new code comments.\n"
        "  b.py: 2 comments, baseline allows 1\n"
        "        b.py:1  # x\n"
        "    NEW b.py:2  # y\n"
        "  clean.py: 1 comments, baseline allows 0\n"
        "    NEW clean.py:1  # added" + HOW_TO_FIX
    )
    assert scenario.outcome.output.endswith(LAST_RULE)


def a_repo_whose_comments_were_all_deleted(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_committed_edit(scenario, path="a.py", text="value = 1\n")
    given.a_committed_edit(scenario, path="b.py", text="value = 3\n")


def test_the_report_of_a_loose_baseline_in_ci_lists_each_change(scenario: Scenario) -> None:
    a_repo_whose_comments_were_all_deleted(scenario)
    when.the_check_runs_in_ci(scenario)
    assert scenario.outcome == Outcome(
        1,
        "comment-check: the baseline is not tight. Commit locally so the hook lowers it:\n"
        "  a.py: 2 -> 0\n"
        "  b.py: 1 -> 0\n",
    )


def test_the_report_of_a_lowered_baseline_lists_each_change(scenario: Scenario) -> None:
    a_repo_whose_comments_were_all_deleted(scenario)
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(
        1,
        "comment-check: lowered .comment-baseline.json. Stage it and commit again:\n"
        "  a.py: 2 -> 0\n"
        "  b.py: 1 -> 0\n",
    )


def test_a_branch_that_adopts_the_ban_has_no_baseline_at_its_base_to_compare(
    scenario: Scenario,
) -> None:
    given.a_repo_with(scenario, files=COMMENTED)
    scenario.start_feature_branch_in_a_clone()
    given.an_adopted_repo_with(scenario, files={})
    when.the_check_runs_in_ci(scenario)
    assert scenario.outcome == Outcome(0, "")


def test_a_comment_in_a_renamed_file_that_had_none_is_new(scenario: Scenario) -> None:
    code = "first = 1\nsecond = 2\nthird = 3\nfourth = 4\nfifth = 5\n"
    given.an_adopted_repo_with(scenario, files={"a.py": "# one\nvalue = 1\n", "d.py": code})
    given.a_staged_rename(scenario, source="d.py", target="e.py")
    given.a_staged_edit(scenario, path="e.py", text="# two\n" + code)
    when.the_check_runs(scenario)
    assert "\n  e.py: 1 comments, baseline allows 0\n" in scenario.outcome.output
