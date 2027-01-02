import pytest

from checks.common.check_file_size.interface import main
from tests.workdir import GivenFiles, Outcome, ThenOutcome, Workdir


class _When:
    def the_check_runs(self, workdir: Workdir, *args: str) -> None:
        workdir.run(main, list(args))

    def the_check_exits_on(self, workdir: Workdir, *args: str) -> None:
        with pytest.raises(SystemExit) as stopped:
            main(list(args))
        workdir.outcome = Outcome(int(str(stopped.value.code)), workdir.capsys.readouterr().err)


class _Then(ThenOutcome):
    def it_failed_printing(self, workdir: Workdir, output: str) -> None:
        assert workdir.outcome == Outcome(1, output)

    def it_was_refused(self, workdir: Workdir, text: str) -> None:
        assert workdir.outcome.code == 2, workdir.outcome.output
        assert text in workdir.outcome.output, workdir.outcome.output

    def the_output_omitted(self, workdir: Workdir, text: str) -> None:
        assert text not in workdir.outcome.output, workdir.outcome.output


given = GivenFiles()
when = _When()
then = _Then()
