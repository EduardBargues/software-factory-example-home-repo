from tests.shared_checks_dsl import Workdir, given, then, when

CHECK = "check-file-size"


def test_when_every_file_is_within_the_budget(workdir: Workdir) -> None:
    given.files(workdir, {"a.py": "x" * 24_000})
    when.the_check_runs(workdir, CHECK, "a.py")
    then.it_passed(workdir)


def test_when_a_file_is_over_the_budget(workdir: Workdir) -> None:
    given.files(workdir, {"a.py": "x" * 24_001, "b.ts": "x" * 10})
    when.the_check_runs(workdir, CHECK, "a.py", "b.ts")
    then.it_failed(workdir, saying=["a.py: ~6000 tokens (budget 6000)", "Split each file"])
    then.the_output_omits(workdir, "b.ts")


def test_when_the_budget_is_an_argument(workdir: Workdir) -> None:
    given.files(workdir, {"a.ts": "x" * 401})
    when.the_check_runs(workdir, CHECK, "--max-tokens", "100", "a.ts")
    then.it_failed(workdir, saying=["a.ts: ~100 tokens (budget 100)"])


def test_when_a_path_is_not_a_file(workdir: Workdir) -> None:
    given.files(workdir, {"dir/a.py": ""})
    when.the_check_runs(workdir, CHECK, "dir", "gone.py")
    then.it_passed(workdir)
