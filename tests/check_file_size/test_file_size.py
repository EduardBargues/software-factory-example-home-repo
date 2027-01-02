from tests.check_file_size.dsl import given, then, when
from tests.workdir import Workdir


def test_when_every_file_is_within_the_budget(workdir: Workdir) -> None:
    given.files(workdir, {"a.py": "x" * 24_000})
    when.the_check_runs(workdir, "a.py")
    then.it_passed(workdir)


def test_when_a_file_is_over_the_budget(workdir: Workdir) -> None:
    given.files(workdir, {"a.py": "x" * 24_001, "b.ts": "x" * 10})
    when.the_check_runs(workdir, "a.py", "b.ts")
    then.it_failed(workdir, saying=["a.py: ~6000 tokens (budget 6000)", "Split each file"])
    then.the_output_omitted(workdir, "b.ts")


def test_when_the_budget_is_an_argument(workdir: Workdir) -> None:
    given.files(workdir, {"a.ts": "x" * 401})
    when.the_check_runs(workdir, "--max-tokens", "100", "a.ts")
    then.it_failed(workdir, saying=["a.ts: ~100 tokens (budget 100)"])


def test_when_a_path_is_not_a_file(workdir: Workdir) -> None:
    given.files(workdir, {"dir/a.py": ""})
    when.the_check_runs(workdir, "dir", "gone.py")
    then.it_passed(workdir)


def test_the_report_names_the_cap_each_file_and_how_to_split(workdir: Workdir) -> None:
    given.files(workdir, {"a.py": "x" * 24_004})
    when.the_check_runs(workdir, "a.py")
    then.it_printed(
        workdir,
        "File-size cap: these files are too large to navigate well:\n"
        "  - a.py: ~6001 tokens (budget 6000)\n"
        "\nSplit each file along a seam: move a cohesive class or group of functions into a "
        "new module and import it back. Keep each module focused on one responsibility. "
        "Then stage the files and commit again.\n",
    )


def test_when_the_budget_is_not_a_number(workdir: Workdir) -> None:
    given.files(workdir, {"a.ts": "x"})
    when.the_check_is_refused(workdir, "--max-tokens", "many", "a.ts")
    then.it_was_refused(workdir, "check-file-size: error: argument --max-tokens: invalid int")
