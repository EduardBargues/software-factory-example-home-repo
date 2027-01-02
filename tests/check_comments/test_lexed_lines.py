from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario


def test_blank_lines_opening_a_file_count_toward_its_line_numbers(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files={"a.ts": "let x = 1;\n"})
    given.a_staged_edit(scenario, path="a.ts", text="\n\n// c\nlet x = 1;\n")
    when.the_check_runs(scenario)
    then.the_comments_were_on(scenario, path="a.ts", lines=[3])


def test_a_block_comment_may_open_a_file(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.ts": "/* a */\nlet x = 1;\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.ts": 1})


def test_two_block_comments_side_by_side_count_as_two(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.tf": "/* a\n*//* b */\n", "b.ts": "/* a *//* b */\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.tf": 2, "b.ts": 2})
