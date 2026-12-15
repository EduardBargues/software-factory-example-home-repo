import os
import stat
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import pytest

from checks.common import check_file_size
from checks.python import bump_coverage_baseline, check_test_conventions

CHECKS: dict[str, Callable[[list[str]], int]] = {
    "check-file-size": check_file_size.main,
    "check-test-conventions": check_test_conventions.main,
    "bump-coverage-baseline": bump_coverage_baseline.main,
}


@dataclass(frozen=True)
class Outcome:
    code: int
    output: str


class Workdir:
    def __init__(
        self,
        tmp_path: Path,
        monkeypatch: pytest.MonkeyPatch,
        capsys: pytest.CaptureFixture[str],
    ) -> None:
        self.tmp_path = tmp_path
        self.monkeypatch = monkeypatch
        self.capsys = capsys
        self.outcome = Outcome(0, "")
        monkeypatch.delenv("CI", raising=False)
        repo = tmp_path / "repo"
        repo.mkdir()
        monkeypatch.chdir(repo)

    def write(self, files: dict[str, str]) -> None:
        for name, text in files.items():
            target = Path(name)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")

    def run(self, check: str, args: list[str]) -> None:
        code = CHECKS[check](args)
        captured = self.capsys.readouterr()
        self.outcome = Outcome(code, captured.out + captured.err)


class _Given:
    def files(self, workdir: Workdir, files: dict[str, str]) -> None:
        workdir.write(files)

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
    def the_check_runs(self, workdir: Workdir, check: str, *args: str) -> None:
        workdir.run(check, list(args))


class _Then:
    def it_passed(self, workdir: Workdir) -> None:
        assert workdir.outcome == Outcome(0, ""), workdir.outcome.output

    def it_failed(self, workdir: Workdir, *, saying: list[str]) -> None:
        assert workdir.outcome.code == 1, workdir.outcome.output
        for text in saying:
            assert text in workdir.outcome.output, workdir.outcome.output

    def the_output_omits(self, workdir: Workdir, text: str) -> None:
        assert text not in workdir.outcome.output, workdir.outcome.output

    def the_file_reads(self, workdir: Workdir, path: str, text: str) -> None:
        assert Path(path).read_text(encoding="utf-8") == text


given = _Given()
when = _When()
then = _Then()
