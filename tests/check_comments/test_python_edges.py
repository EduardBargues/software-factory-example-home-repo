from tests.check_comments.dsl import given, then, when
from tests.workdir import Outcome, Scenario


def test_a_file_that_is_only_a_shebang_has_no_comments(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.py": "#!/usr/bin/env python3\n", "b.py": ""})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={})


def test_a_script_metadata_block_may_end_its_lines_with_spaces(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={"a.py": '# /// script   \n# dependencies = ["x"]\n# ///  \n# counted\nvalue = 1\n'},
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 1})


def test_python_that_is_not_utf8_is_named_with_the_reason(scenario: Scenario) -> None:
    given.a_repo_with_bytes(scenario, files={"a.py": b"value = '\xff'\n"})
    when.the_ban_is_adopted(scenario)
    assert scenario.outcome == Outcome(
        1,
        "comment-check: cannot read a.py: invalid or missing encoding declaration."
        " Fix the file so it parses.\n",
    )


def test_python_that_does_not_parse_is_named_with_the_reason(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.py": "value = = 1\n"})
    when.the_ban_is_adopted(scenario)
    assert scenario.outcome == Outcome(
        1,
        "comment-check: cannot read a.py: invalid syntax (<unknown>, line 1)."
        " Fix the file so it parses.\n",
    )


def test_a_docstring_is_listed_by_its_first_line(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files={"clean.py": "value = 2\n"})
    given.a_staged_edit(
        scenario,
        path="clean.py",
        text='def f():\n    """\n    Summary.\n\n    More.\n    """\n\n\ndef g():\n    """ """\n',
    )
    when.the_check_runs(scenario)
    then.the_new_comments_were_marked(
        scenario, marked=['clean.py:2  """Summary."""', 'clean.py:10  """"""'], unmarked=[]
    )


def test_an_empty_script_metadata_block_holds_no_comments(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.py": "# /// script\n# ///\n# counted\nvalue = 1\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 1})


def test_an_async_functions_docstring_is_counted(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.py": 'async def run() -> None:\n    """Run."""\n'})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 1})
