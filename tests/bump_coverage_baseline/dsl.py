import os
import stat
from pathlib import Path

from checks.python.bump_coverage_baseline.interface import main
from tests.workdir import GivenFiles, ThenOutcome, Workdir


class _Given(GivenFiles):
    def a_coverage_report(self, workdir: Workdir, *, statements: int, percent: str) -> None:
        self.a_coverage_report_reading(
            workdir,
            f"Name Stmts Miss Branch BrPart Cover\\nTOTAL {statements} 0 0 0 {percent}%%\\n",
        )

    def a_coverage_report_reading(self, workdir: Workdir, report: str) -> None:
        bin_dir = workdir.tmp_path / "bin"
        bin_dir.mkdir(exist_ok=True)
        uv = bin_dir / "uv"
        uv.write_text(
            f'#!/bin/sh\nprintf "{report}"\n',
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


class _Then(ThenOutcome):
    def the_file_was(self, workdir: Workdir, path: str, text: str) -> None:
        assert Path(path).read_text(encoding="utf-8") == text


given = _Given()
when = _When()
then = _Then()
