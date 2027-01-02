from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario


def test_a_run_block_that_ends_the_file_holds_no_comments(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.yml": "# real\nrun: |\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.yml": 1})


def test_a_block_with_no_body_does_not_hide_the_blocks_after_it(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.yml": "run: |\nx: 1\nrun: |\n  # real\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.yml": 1})


def test_a_run_block_is_read_as_shell(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={"a.yml": 'run: |\n  [[ "$first" =~ ^(#{1,6}[[:space:]]*)?Request ]] && echo ok\n'},
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={})
