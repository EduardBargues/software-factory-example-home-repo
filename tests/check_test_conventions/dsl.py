from checks.python.check_test_conventions.interface import main
from tests.workdir import GivenFiles, ThenOutcome, Workdir


class _When:
    def the_check_runs(self, workdir: Workdir, *args: str) -> None:
        workdir.run(main, list(args))


given = GivenFiles()
when = _When()
then = ThenOutcome()
