import os
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import pytest

CLEARED_ENV = ("CI", "GITHUB_BASE_REF", "COMMENT_BASELINE_BASE")
GIT_IDENTITY = {
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_AUTHOR_NAME": "factory-test",
    "GIT_AUTHOR_EMAIL": "factory-test@example.invalid",
    "GIT_COMMITTER_NAME": "factory-test",
    "GIT_COMMITTER_EMAIL": "factory-test@example.invalid",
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

    def run(self, check: Callable[[list[str]], int], args: list[str]) -> None:
        code = check(args)
        captured = self.capsys.readouterr()
        self.outcome = Outcome(code, captured.out + captured.err)


class Scenario(Workdir):
    def __init__(
        self,
        tmp_path: Path,
        monkeypatch: pytest.MonkeyPatch,
        capsys: pytest.CaptureFixture[str],
    ) -> None:
        super().__init__(tmp_path, monkeypatch, capsys)
        for name in [*CLEARED_ENV, *(key for key in os.environ if key.startswith("GIT_"))]:
            monkeypatch.delenv(name, raising=False)
        for name, value in GIT_IDENTITY.items():
            monkeypatch.setenv(name, value)
        self.git("init", "-q", "-b", "main")

    def git(self, *args: str) -> str:
        done = subprocess.run(["git", *args], capture_output=True, text=True, check=True)
        return done.stdout

    def commit(self) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "change")

    def start_feature_branch_in_a_clone(self) -> None:
        clone = self.tmp_path / "clone"
        self.git("clone", "-q", str(Path.cwd()), str(clone))
        self.monkeypatch.chdir(clone)
        self.git("checkout", "-q", "-b", "feature")


class GivenFiles:
    def files(self, workdir: Workdir, files: dict[str, str]) -> None:
        workdir.write(files)


class ThenOutcome:
    def it_passed(self, workdir: Workdir) -> None:
        assert workdir.outcome == Outcome(0, ""), workdir.outcome.output

    def it_failed(self, workdir: Workdir, *, saying: list[str]) -> None:
        assert workdir.outcome.code == 1, workdir.outcome.output
        for text in saying:
            assert text in workdir.outcome.output, workdir.outcome.output
