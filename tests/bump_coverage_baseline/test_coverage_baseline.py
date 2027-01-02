import subprocess

import pytest

from tests.bump_coverage_baseline.dsl import given, then, when
from tests.workdir import Workdir

PYPROJECT = '[tool.coverage.report]\nprecision = 2\nfail_under = 80\n\n[tool.x]\nname = "a"\n'


def test_when_coverage_improved(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="85.71")
    when.the_check_runs(workdir)
    then.it_failed(
        workdir,
        saying=[
            "Coverage improved to 85.71% — raised the baseline 80% -> 85% in pyproject.toml.",
            "Commit the updated pyproject.toml and push again.",
        ],
    )
    then.the_file_was(workdir, "pyproject.toml", PYPROJECT.replace("80", "85"))


def test_when_coverage_is_above_the_cap(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="99.00")
    when.the_check_runs(workdir, "--cap", "95")
    then.it_failed(workdir, saying=["80% -> 95%"])


def test_when_there_is_no_baseline_yet(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": "[tool.x]\n"})
    given.a_coverage_report(workdir, statements=50, percent="70.00")
    when.the_check_runs(workdir)
    then.it_failed(workdir, saying=["0% -> 70%"])


def test_when_coverage_did_not_improve(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="80.99")
    when.the_check_runs(workdir)
    then.it_passed(workdir)
    then.the_file_was(workdir, "pyproject.toml", PYPROJECT)


def test_when_there_are_too_few_statements(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=9, percent="100.00")
    when.the_check_runs(workdir)
    then.it_passed(workdir)


def test_when_running_in_ci(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="99.00")
    given.ci(workdir)
    when.the_check_runs(workdir)
    then.it_passed(workdir)
    then.the_file_was(workdir, "pyproject.toml", PYPROJECT)


def test_when_there_is_no_coverage_data(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    when.the_check_runs(workdir)
    then.it_passed(workdir)


def test_when_the_report_has_no_total_line(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report_reading(workdir, "Name Stmts Miss Cover\\na.py 50 0 100%%\\n")
    when.the_check_runs(workdir)
    then.it_passed(workdir)


def test_the_cap_is_90_by_default(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="99.00")
    when.the_check_runs(workdir)
    then.it_failed(workdir, saying=["80% -> 90%"])
    then.the_file_was(workdir, "pyproject.toml", PYPROJECT.replace("80", "90"))


def test_ten_statements_are_enough_to_raise_the_baseline(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=10, percent="85.00")
    when.the_check_runs(workdir)
    then.it_failed(workdir, saying=["80% -> 85%"])


def test_when_the_statements_floor_is_an_argument(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=5, percent="85.00")
    when.the_check_runs(workdir, "--min-statements", "5")
    then.it_failed(workdir, saying=["80% -> 85%"])


def test_when_the_settings_file_is_an_argument(workdir: Workdir) -> None:
    given.files(workdir, {"settings/pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="85.00")
    when.the_check_runs(workdir, "--pyproject", "settings/pyproject.toml")
    then.it_failed(workdir, saying=["in settings/pyproject.toml."])
    then.the_file_was(workdir, "settings/pyproject.toml", PYPROJECT.replace("80", "85"))


def test_when_the_coverage_report_fails(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report_that_fails(workdir)
    with pytest.raises(subprocess.CalledProcessError):
        when.the_check_runs(workdir)


def test_a_report_with_no_total_line_keeps_the_baseline_whatever_the_floor(
    workdir: Workdir,
) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report_reading(workdir, "Name Stmts Miss Cover\\na.py 50 0 100%%\\n")
    when.the_check_runs(workdir, "--min-statements", "0")
    then.it_passed(workdir)
    then.the_file_was(workdir, "pyproject.toml", PYPROJECT)


def test_a_statements_floor_that_is_not_a_number_is_refused(workdir: Workdir) -> None:
    refused = when.the_check_is_refused(workdir, "--min-statements", "few")
    assert "bump-coverage-baseline: error: argument --min-statements: invalid int" in refused
