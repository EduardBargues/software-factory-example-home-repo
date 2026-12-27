from pathlib import Path

from tests.rebase_prs.dsl import given, then, when


def test_when_main_moves_each_pr_outside_a_stack_is_rebased(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.a_pr(project, 1, "one", {"one.txt": "1"})
    given.a_pr(project, 2, "two", {"two.txt": "2"})
    given.a_pr(project, 3, "three", {"three.txt": "3"})
    given.a_commit(project, "main", {"main.txt": "new"})
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branch_holds(project, "one", on="main", commits=["one: one.txt"])
    then.branch_holds(project, "two", on="main", commits=["two: two.txt"])
    then.branch_holds(project, "three", on="main", commits=["three: three.txt"])
    then.nothing_was_commented(project)


def test_when_a_pr_outside_a_stack_conflicts_only_that_pr_is_left_untouched(
    tmp_path: Path,
) -> None:
    project = given.a_project(tmp_path)
    given.a_pr(project, 1, "one", {"one.txt": "1"})
    given.a_pr(project, 2, "two", {"shared.txt": "2"})
    given.a_commit(project, "main", {"shared.txt": "new"})
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branches_did_not_move(project, "two")
    then.the_only_comment_is(project, on=2, saying=["`main`", "conflict"])
    then.branch_holds(project, "one", on="main", commits=["one: one.txt"])


def test_when_a_pr_is_labelled_only_that_pr_is_rebased(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.a_pr(project, 1, "one", {"one.txt": "1"})
    given.a_pr(project, 2, "two", {"two.txt": "2"})
    given.a_commit(project, "main", {"main.txt": "new"})
    when.the_rebase_runs(project, labelled=1)
    then.it_succeeded(project)
    then.branch_holds(project, "one", on="main", commits=["one: one.txt"])
    then.branches_did_not_move(project, "two")


def test_when_a_pr_comes_from_a_fork_it_is_skipped(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.a_pr_from_a_fork(project, 1)
    given.a_pr(project, 2, "two", {"two.txt": "2"})
    given.a_commit(project, "main", {"main.txt": "new"})
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branches_did_not_move(project, "main")
    then.branch_holds(project, "two", on="main", commits=["two: two.txt"])


def test_when_the_prs_cannot_be_listed_it_fails_with_the_error(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.listing_prs_will_fail(project, "gh: Server Error (HTTP 502)")
    when.the_rebase_runs(project)
    then.it_failed_with(project, "gh: Server Error (HTTP 502)")


def test_when_main_moves_a_stack_is_rebased_from_the_bottom_up(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.a_stack(
        project,
        (1, "one", {"one.txt": "1"}),
        (2, "two", {"two.txt": "2"}),
        (3, "three", {"three.txt": "3"}),
    )
    given.a_commit(project, "main", {"main.txt": "new"})
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branch_holds(project, "one", on="main", commits=["one: one.txt"])
    then.branch_holds(project, "two", on="one", commits=["two: two.txt"])
    then.branch_holds(project, "three", on="two", commits=["three: three.txt"])
    then.nothing_was_commented(project)


def test_when_a_lower_pr_of_a_stack_gets_a_commit_the_prs_above_move_onto_it(
    tmp_path: Path,
) -> None:
    project = given.a_project(tmp_path)
    given.a_stack(project, (1, "one", {"one.txt": "1"}), (2, "two", {"two.txt": "2"}))
    given.a_commit(project, "one", {"fix.txt": "fix"})
    given.a_commit(project, "main", {"main.txt": "new"})
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branch_holds(project, "one", on="main", commits=["one: one.txt", "one: fix.txt"])
    then.branch_holds(project, "two", on="one", commits=["two: two.txt"])


def test_when_a_pr_of_a_stack_conflicts_the_whole_stack_is_left_untouched(
    tmp_path: Path,
) -> None:
    project = given.a_project(tmp_path)
    given.a_stack(
        project,
        (1, "one", {"one.txt": "1"}),
        (2, "two", {"shared.txt": "2"}),
        (3, "three", {"three.txt": "3"}),
    )
    given.a_pr(project, 4, "four", {"four.txt": "4"})
    given.a_commit(project, "main", {"shared.txt": "new"})
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branches_did_not_move(project, "one", "two", "three")
    then.the_only_comment_is(project, on=2, saying=["#2", "PR stack", "conflict"])
    then.branch_holds(project, "four", on="main", commits=["four: four.txt"])


def test_when_one_pr_of_a_stack_is_labelled_its_whole_stack_is_rebased(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.a_stack(project, (1, "one", {"one.txt": "1"}), (2, "two", {"two.txt": "2"}))
    given.a_pr(project, 3, "three", {"three.txt": "3"})
    given.a_commit(project, "main", {"main.txt": "new"})
    when.the_rebase_runs(project, labelled=2)
    then.it_succeeded(project)
    then.branch_holds(project, "one", on="main", commits=["one: one.txt"])
    then.branch_holds(project, "two", on="one", commits=["two: two.txt"])
    then.branches_did_not_move(project, "three")


def test_when_a_stack_is_up_to_date_nothing_moves(tmp_path: Path) -> None:
    project = given.a_project(tmp_path)
    given.a_stack(project, (1, "one", {"one.txt": "1"}), (2, "two", {"two.txt": "2"}))
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branches_did_not_move(project, "one", "two")
    then.nothing_was_commented(project)


def test_when_the_push_of_one_pr_of_a_stack_is_refused_no_pr_of_it_changes(
    tmp_path: Path,
) -> None:
    project = given.a_project(tmp_path)
    given.a_stack(project, (1, "one", {"one.txt": "1"}), (2, "two", {"two.txt": "2"}))
    given.a_commit(project, "main", {"main.txt": "new"})
    given.the_remote_will_refuse(project, "two")
    when.the_rebase_runs(project)
    then.it_succeeded(project)
    then.branches_did_not_move(project, "one", "two")
