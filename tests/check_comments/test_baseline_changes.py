from pathlib import Path

import pytest

from checks.common.check_comments.interface import main
from tests.check_comments.dsl import BASELINE, given, when
from tests.workdir import Outcome, Scenario

COMMENTED = {"a.py": "# one\n# two\nvalue = 1\n", "c.py": "# three\n# four\nother = 2\n"}
LOWERED = f"comment-check: lowered {BASELINE}. Stage it and commit again:\n"


def test_a_rename_is_reported_as_a_move_alone(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rename(scenario, source="a.py", target="b.py")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  moved a.py -> b.py (2)\n")
    assert Path(BASELINE).read_text(encoding="utf-8") == (
        '{\n  "files": {\n    "b.py": 2,\n    "c.py": 2\n  }\n}\n'
    )


def test_a_rename_the_baseline_already_names_is_no_move(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rename(scenario, source="a.py", target="b.py")
    given.a_baseline_edited_by_hand(scenario, counts={"b.py": 2, "c.py": 2})
    given.a_staged_edit(scenario, path="c.py", text="# three\nother = 2\n")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  c.py: 2 -> 1\n")


def test_a_rename_whose_old_name_stays_in_the_baseline_drops_it(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rename(scenario, source="a.py", target="b.py")
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 2, "b.py": 2, "c.py": 2})
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  a.py: 2 -> 0\n")


def test_a_deleted_file_is_reported_alone(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_deletion(scenario, path="a.py")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  a.py: 2 -> 0\n")


def test_a_file_deleted_but_not_staged_is_reported(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    Path("a.py").unlink()
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  a.py: 2 -> 0\n")


@pytest.mark.parametrize("baseline", ["{}\n", "", "\n"])
def test_a_baseline_without_files_counts_nothing(scenario: Scenario, baseline: str) -> None:
    given.a_repo_with(scenario, files={"a.py": "# one\nvalue = 1\n", BASELINE: baseline})
    when.the_check_runs(scenario)
    assert "\n  a.py: 1 comments, baseline allows 0\n" in scenario.outcome.output


def test_the_base_can_be_named(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_committed_edit(scenario, path=BASELINE, text='{"files": {"a.py": 2, "c.py": 1}}')
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 2, "c.py": 3})
    scenario.monkeypatch.setenv("COMMENT_BASELINE_BASE", "HEAD~1")
    scenario.run(main, [])
    assert scenario.outcome.output.startswith(
        "comment-check: the baseline was raised. Counts may only go down.\n"
        "  c.py: baseline 3, but HEAD~1 allows 2\n"
    )


def test_a_renamed_file_the_base_had_no_comments_in_is_a_raise(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files={**COMMENTED, "d.py": "more = 3\nless = 4\n"})
    given.a_staged_rename(scenario, source="d.py", target="e.py")
    given.a_staged_edit(scenario, path="e.py", text="# five\nmore = 3\nless = 4\n")
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 2, "c.py": 2, "e.py": 1})
    when.the_check_runs(scenario)
    assert "\n  e.py: baseline 1, but HEAD allows 0\n" in scenario.outcome.output


def test_a_rename_whose_old_name_is_reused_lists_both_names(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_rename(scenario, source="a.py", target="b.py")
    scenario.write({"a.py": "# five\nvalue = 3\n"})
    scenario.git("add", "-N", "a.py")
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  a.py: 2 -> 1\n  b.py: 0 -> 2\n")


def test_a_renamed_file_whose_comments_were_all_deleted_is_no_move(scenario: Scenario) -> None:
    code = "first = 1\nsecond = 2\nthird = 3\nfourth = 4\nfifth = 5\n"
    given.an_adopted_repo_with(scenario, files={"d.py": "# one\n" + code})
    given.a_staged_rename(scenario, source="d.py", target="e.py")
    given.a_staged_edit(scenario, path="e.py", text=code)
    when.the_check_runs(scenario)
    assert scenario.outcome == Outcome(1, f"{LOWERED}  d.py: 1 -> 0\n")


def test_an_empty_base_name_falls_back_to_the_merge_base(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_baseline_edited_by_hand(scenario, counts={"a.py": 3, "c.py": 2})
    scenario.monkeypatch.setenv("COMMENT_BASELINE_BASE", "")
    scenario.run(main, [])
    assert scenario.outcome.output.startswith(
        "comment-check: the baseline was raised. Counts may only go down.\n"
        "  a.py: baseline 3, but HEAD allows 2\n"
    )


def test_raises_are_listed_in_path_order(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_baseline_edited_by_hand(scenario, counts={"c.py": 3, "a.py": 3})
    when.the_check_runs(scenario)
    assert scenario.outcome.output.startswith(
        "comment-check: the baseline was raised. Counts may only go down.\n"
        "  a.py: baseline 3, but HEAD allows 2\n"
        "  c.py: baseline 3, but HEAD allows 2\n"
    )


def test_changes_are_listed_in_path_order(scenario: Scenario) -> None:
    paths = [f"{name}.py" for name in "abcdef"]
    given.an_adopted_repo_with(scenario, files=dict.fromkeys(paths, "# one\nvalue = 1\n"))
    for path in paths:
        given.a_staged_deletion(scenario, path=path)
    when.the_check_runs(scenario)
    listed = "".join(f"  {path}: 1 -> 0\n" for path in paths)
    assert scenario.outcome == Outcome(1, f"{LOWERED}{listed}")
