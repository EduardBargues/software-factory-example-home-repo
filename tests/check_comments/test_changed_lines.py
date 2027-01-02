from tests.check_comments.dsl import given, then, when
from tests.workdir import Outcome, Scenario

COMMENTED = {"a.py": "# one\n# two\nvalue = 1\n", "b.py": "# x\nvalue = 3\n"}
LOWERED = "comment-check: lowered .comment-baseline.json. Stage it and commit again:\n"


def test_every_staged_rename_carries_its_count(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files={**COMMENTED, "c.py": "value = 2\n"})
    given.a_staged_edit(scenario, path="c.py", text="value = 4\n")
    given.a_staged_rename(scenario, source="a.py", target="y.py")
    given.a_staged_rename(scenario, source="b.py", target="z.py")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(
        1, LOWERED + "  moved a.py -> y.py (2)\n  moved b.py -> z.py (1)\n"
    )


def test_a_rename_is_found_when_git_is_set_not_to_look_for_renames(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    scenario.git("config", "diff.renames", "false")
    given.a_staged_rename(scenario, source="a.py", target="y.py")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, LOWERED + "  moved a.py -> y.py (2)\n")


def test_a_rename_keeps_its_count_when_git_is_set_to_find_copies(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files={**COMMENTED, "c.py": "value = 2\n"})
    scenario.git("config", "diff.renames", "copies")
    given.a_staged_edit(scenario, path="b_copy.py", text="value = 2\n")
    given.a_staged_edit(scenario, path="c.py", text="value = 4\n")
    given.a_staged_rename(scenario, source="a.py", target="y.py")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, LOWERED + "  moved a.py -> y.py (2)\n")


def test_a_rename_counts_as_staged_whatever_the_working_tree_holds(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rename(scenario, source="a.py", target="y.py")
    rewritten = "# one\n# two\n" + "".join(f"v{i} = {i}\n" for i in range(20))
    given.an_unstaged_edit(scenario, path="y.py", text=rewritten)
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, LOWERED + "  moved a.py -> y.py (2)\n")


def test_ci_compares_a_branchs_renames_with_its_base(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    scenario.start_feature_branch_in_a_clone()
    given.a_staged_rename(scenario, source="a.py", target="y.py")
    scenario.commit()
    when.the_check_runs_in_ci(scenario)
    then.it_failed(scenario, saying=["not tight", "  moved a.py -> y.py (2)"])


def test_ci_marks_the_comments_a_branch_added_since_its_base(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    scenario.start_feature_branch_in_a_clone()
    given.a_committed_edit(scenario, path="b.py", text="# x\nvalue = 3\n# y\n")
    when.the_check_runs_in_ci(scenario)
    then.the_new_comments_were_marked(scenario, marked=["b.py:3  # y"], unmarked=["b.py:1  # x"])


def test_only_staged_comments_are_marked_new(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="b.py", text="# x\n# staged\nvalue = 3\n")
    given.an_unstaged_edit(scenario, path="b.py", text="# x\n# staged\nvalue = 3\n# unstaged\n")
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(
        scenario, marked=["b.py:2  # staged"], unmarked=["b.py:4  # unstaged"]
    )


def test_each_file_is_marked_by_its_own_added_lines(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="a.py", text="value = 0\n# one\n# two\nvalue = 1\n")
    given.a_staged_edit(scenario, path="b.py", text="# x\nvalue = 3\n# y\n")
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(scenario, marked=["b.py:3  # y"], unmarked=["b.py:1  # x"])


def test_a_file_whose_name_starts_with_a_dash_is_marked_too(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="-b.py", text="value = 4  # new\n")
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(scenario, marked=["-b.py:1  # new"], unmarked=[])


def test_a_deleted_line_does_not_mark_the_comment_above_it(scenario: Scenario) -> None:
    files = {**COMMENTED, "c.py": "# kept\nold = 1\nvalue = 2\n"}
    given.an_adopted_repo_with(scenario, files=files)
    given.a_staged_edit(scenario, path="c.py", text="# kept\nvalue = 2\n# added\n")
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(
        scenario, marked=["c.py:3  # added"], unmarked=["c.py:1  # kept"]
    )
