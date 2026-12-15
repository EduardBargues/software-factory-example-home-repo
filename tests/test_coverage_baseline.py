from tests.shared_checks_dsl import Workdir, given, then, when

CHECK = "bump-coverage-baseline"
PYPROJECT = '[tool.coverage.report]\nprecision = 2\nfail_under = 80\n\n[tool.x]\nname = "a"\n'


def test_when_coverage_improved(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="85.71")
    when.the_check_runs(workdir, CHECK)
    then.it_failed(
        workdir,
        saying=[
            "Coverage improved to 85.71% — raised the baseline 80% -> 85% in pyproject.toml.",
            "Commit the updated pyproject.toml and push again.",
        ],
    )
    then.the_file_reads(workdir, "pyproject.toml", PYPROJECT.replace("80", "85"))


def test_when_coverage_is_above_the_cap(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="99.00")
    when.the_check_runs(workdir, CHECK, "--cap", "95")
    then.it_failed(workdir, saying=["80% -> 95%"])


def test_when_there_is_no_baseline_yet(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": "[tool.x]\n"})
    given.a_coverage_report(workdir, statements=50, percent="70.00")
    when.the_check_runs(workdir, CHECK)
    then.it_failed(workdir, saying=["0% -> 70%"])


def test_when_coverage_did_not_improve(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="80.99")
    when.the_check_runs(workdir, CHECK)
    then.it_passed(workdir)
    then.the_file_reads(workdir, "pyproject.toml", PYPROJECT)


def test_when_there_are_too_few_statements(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=9, percent="100.00")
    when.the_check_runs(workdir, CHECK)
    then.it_passed(workdir)


def test_when_running_in_ci(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report(workdir, statements=50, percent="99.00")
    given.ci(workdir)
    when.the_check_runs(workdir, CHECK)
    then.it_passed(workdir)
    then.the_file_reads(workdir, "pyproject.toml", PYPROJECT)


def test_when_there_is_no_coverage_data(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    when.the_check_runs(workdir, CHECK)
    then.it_passed(workdir)


def test_when_the_report_has_no_total_line(workdir: Workdir) -> None:
    given.files(workdir, {"pyproject.toml": PYPROJECT})
    given.a_coverage_report_reading(workdir, "Name Stmts Miss Cover\\na.py 50 0 100%%\\n")
    when.the_check_runs(workdir, CHECK)
    then.it_passed(workdir)
