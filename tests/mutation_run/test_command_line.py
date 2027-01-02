import pytest

from checks.python.mutation_run.interface import main
from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario


def test_the_help_names_the_command_and_each_scope(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COLUMNS", "80")
    with pytest.raises(SystemExit):
        main(["--help"])

    assert capsys.readouterr().out == (
        "usage: mutation-run [-h] [--touched-files | --all | --file PATH]\n\n"
        "Break the code on purpose and list the breaks the tests miss.\n\n"
        "options:\n"
        "  -h, --help       show this help message and exit\n"
        "  --touched-files  grade the whole of each file you touched, before and after\n"
        "                   the change\n"
        "  --all            grade the whole repo, not only the lines you changed\n"
        "  --file PATH      grade the whole of one file, whatever the branch changed\n"
    )


def test_the_command_grades_only_the_changed_engine_lines_by_default(scenario: Scenario) -> None:
    given.a_changed_engine_line_beside_an_unchanged_one_no_test_checks(scenario)
    when.the_command_runs(scenario)
    then.it_printed(scenario, "Mutation score: 100% (1 of 1 mutants caught)\n")
