from io import StringIO

import pytest

from checks.python.test_scores.interface import main
from tests.test_scores.dsl import given, then, when
from tests.workdir import Scenario


class _StdoutKeptOnlyWhenFlushed(StringIO):
    kept = ""

    def flush(self) -> None:
        self.kept = self.getvalue()


def test_the_help_names_the_command_and_what_it_prints(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COLUMNS", "200")
    with pytest.raises(SystemExit):
        main(["--help"])

    assert capsys.readouterr().out.startswith(
        "usage: test-scores [-h]\n\n"
        "Score the tests of a merged change, one name=percentage line per score.\n"
    )


def test_a_blank_score_ends_its_reason_at_the_last_line_of_output(scenario: Scenario) -> None:
    given.a_merged_change_that_breaks_a_test(scenario)
    printed = when.the_tests_are_scored(scenario)
    assert printed.reasons.startswith("coverage is blank: the tests already fail\n")
    assert "1 failed" in printed.reasons.splitlines()[-1]
    assert printed.reasons.endswith("\n")
    assert not printed.reasons.endswith("\n\n")


def test_a_repo_that_does_not_measure_coverage_shows_what_coverage_said(
    scenario: Scenario,
) -> None:
    given.a_merged_change_its_tests_check(scenario)
    given.coverage_is_not_measured(scenario)
    printed = when.the_tests_are_scored(scenario)
    then.only_these_scores_were_given(
        printed, [], saying=["the repo doesn't measure it\nNo data to report."], code=1
    )


def test_a_printed_score_survives_a_run_that_is_killed(scenario: Scenario) -> None:
    given.a_merged_change_its_tests_check(scenario)
    stdout = _StdoutKeptOnlyWhenFlushed()
    scenario.monkeypatch.setattr("sys.stdout", stdout)
    main([])
    assert stdout.kept == "coverage=75\n"
