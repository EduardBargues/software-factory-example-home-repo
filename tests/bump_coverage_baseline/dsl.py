import os
import stat
import subprocess
from pathlib import Path

import pytest

from checks.python.bump_coverage_baseline.interface import main
from tests.workdir import GivenFiles, Outcome, ThenOutcome, Workdir


class _Given(GivenFiles):
    def a_coverage_report(self, workdir: Workdir, *, statements: int, percent: str) -> None:
        self.a_coverage_report_reading(
            workdir,
            f"Name Stmts Miss Branch BrPart Cover\\nTOTAL {statements} 0 0 0 {percent}%%\\n",
        )

    def a_coverage_report_reading(self, workdir: Workdir, report: str) -> None:
        self._uv_running(
            workdir, f'[ "$*" = "run coverage report" ] || exit 3\nprintf "{report}"\n'
        )

    def a_coverage_report_that_fails(self, workdir: Workdir) -> None:
        self._uv_running(workdir, "echo 'No data to report.'\nexit 1\n")

    def _uv_running(self, workdir: Workdir, script: str) -> None:
        bin_dir = workdir.tmp_path / "bin"
        bin_dir.mkdir(exist_ok=True)
        uv = bin_dir / "uv"
        uv.write_text(
            f"#!/bin/sh\n{script}",
            encoding="utf-8",
        )
        uv.chmod(uv.stat().st_mode | stat.S_IXUSR)
        workdir.monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
        workdir.write({".coverage": ""})

    def ci(self, workdir: Workdir) -> None:
        workdir.monkeypatch.setenv("CI", "true")


class _When:
    def the_check_runs(self, workdir: Workdir, *args: str) -> None:
        workdir.run(main, list(args))

    def the_check_is_given(self, workdir: Workdir, *args: str) -> None:
        with pytest.raises(SystemExit) as stopped:
            main(list(args))
        workdir.outcome = Outcome(int(str(stopped.value.code)), workdir.capsys.readouterr().err)

    def the_check_breaks(self, workdir: Workdir) -> None:
        with pytest.raises(subprocess.CalledProcessError) as broken:
            main([])
        workdir.outcome = Outcome(broken.value.returncode, str(broken.value.stdout))


class _Then(ThenOutcome):
    def it_was_refused(self, workdir: Workdir, text: str) -> None:
        assert workdir.outcome.code == 2, workdir.outcome.output
        assert text in workdir.outcome.output, workdir.outcome.output

    def the_report_broke(self, workdir: Workdir, text: str) -> None:
        assert workdir.outcome.code == 1, workdir.outcome.output
        assert text in workdir.outcome.output, workdir.outcome.output

    def the_file_was(self, workdir: Workdir, path: str, text: str) -> None:
        assert Path(path).read_text(encoding="utf-8") == text


given = _Given()
when = _When()
then = _Then()
