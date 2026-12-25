from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario

COMMENTED = {"a.py": "# one\n# two\nvalue = 1\n", "clean.py": "value = 2\n"}


def test_when_no_baseline_exists(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files=COMMENTED)
    when.the_check_runs(scenario)
    then.the_check_failed(scenario, saying="/delete-comment adopt")


def test_when_the_ban_is_adopted(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    when.the_check_runs(scenario)
    then.the_check_passed(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 2})


def test_when_a_comment_is_added_to_a_clean_file(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="clean.py", text="value = 2  # added\n")
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(scenario, marked=["clean.py:1  # added"], unmarked=[])


def test_when_a_comment_is_added_to_a_baselined_file(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="a.py", text="# one\n# two\nvalue = 1\n# three\n")
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(
        scenario, marked=["a.py:4  # three"], unmarked=["a.py:1  # one", "a.py:2  # two"]
    )


def test_when_a_comment_is_deleted(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="a.py", text="# one\nvalue = 1\n")
    when.the_check_runs(scenario)
    then.the_check_failed(scenario, saying="a.py: 2 -> 1")
    then.the_baseline_counted(scenario, counts={"a.py": 1})
    when.the_lowered_baseline_is_staged_and_checked(scenario)
    then.the_check_passed(scenario)


def test_when_ci_finds_a_stale_baseline(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_committed_edit(scenario, path="a.py", text="# one\nvalue = 1\n")
    when.the_check_runs_in_ci(scenario)
    then.the_check_failed(scenario, saying="Commit locally so the hook lowers it")
    then.the_baseline_counted(scenario, counts={"a.py": 2})


def test_when_the_baseline_was_lowered_to_zero_by_hand(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="a.py", text="value = 1\n")
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 0})
    when.the_check_runs(scenario)
    then.the_check_passed(scenario)


def test_when_ci_finds_a_zero_count_entry(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 0})
    given.a_committed_edit(scenario, path="a.py", text="value = 1\n")
    when.the_check_runs_in_ci(scenario)
    then.the_check_passed(scenario)


def test_when_a_file_is_deleted(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_deletion(scenario, path="a.py")
    when.the_check_runs(scenario)
    then.the_check_failed(scenario, saying="a.py: 2 -> 0")
    then.the_baseline_counted(scenario, counts={})
    when.the_lowered_baseline_is_staged_and_checked(scenario)
    then.the_check_passed(scenario)


def test_when_a_file_is_renamed(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rename(scenario, source="a.py", target="b.py")
    when.the_check_runs(scenario)
    then.the_check_failed(scenario, saying="moved a.py -> b.py (2)")
    then.the_baseline_counted(scenario, counts={"b.py": 2})
    when.the_lowered_baseline_is_staged_and_checked(scenario)
    then.the_check_passed(scenario)


def test_when_a_renamed_file_is_heavily_edited(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rewrite_under_a_new_name(
        scenario,
        source="a.py",
        target="b.py",
        text="# one\n# two\nfirst = 1\nsecond = 2\nthird = 3\nfourth = 4\n",
    )
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(
        scenario, marked=["b.py:1  # one", "b.py:2  # two"], unmarked=[]
    )


def test_when_the_baseline_is_raised_by_hand(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="clean.py", text="value = 2  # added\n")
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 2, "clean.py": 1})
    when.the_check_runs(scenario)
    then.the_check_failed(scenario, saying="clean.py: baseline 1")


def test_when_a_branch_raised_the_baseline_before_ci(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_feature_branch_that_raised_the_baseline(
        scenario, path="clean.py", text="value = 2  # added\n", counts={"a.py": 2, "clean.py": 1}
    )
    when.the_check_runs_in_ci(scenario)
    then.the_check_failed(scenario, saying="the baseline was raised")
