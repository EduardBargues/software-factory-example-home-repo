from checks.common.check_file_size.interface import main
from tests.workdir import GivenFiles, ThenOutcome, Workdir


class _When:
    def the_check_runs(self, workdir: Workdir, *args: str) -> None:
        workdir.run(main, list(args))


class _Then(ThenOutcome):
    def the_output_omitted(self, workdir: Workdir, text: str) -> None:
        assert text not in workdir.outcome.output, workdir.outcome.output


given = GivenFiles()
when = _When()
then = _Then()
