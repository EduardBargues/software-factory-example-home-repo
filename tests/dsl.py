import json
import os
import subprocess
from dataclasses import dataclass
from pathlib import Path

import pytest

from checks.common.check_comments import main
from checks.common.comment_detection import comments_in

BASELINE = ".comment-baseline.json"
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


class Scenario:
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
        for name in [*CLEARED_ENV, *(key for key in os.environ if key.startswith("GIT_"))]:
            monkeypatch.delenv(name, raising=False)
        for name, value in GIT_IDENTITY.items():
            monkeypatch.setenv(name, value)
        repo = tmp_path / "repo"
        repo.mkdir()
        monkeypatch.chdir(repo)
        self.git("init", "-q", "-b", "main")

    def git(self, *args: str) -> str:
        done = subprocess.run(["git", *args], capture_output=True, text=True, check=True)
        return done.stdout

    def write(self, files: dict[str, str]) -> None:
        for name, text in files.items():
            target = Path(name)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")

    def commit(self) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "change")

    def run_check(self, *args: str) -> Outcome:
        code = main(list(args))
        self.outcome = Outcome(code, self.capsys.readouterr().out)
        return self.outcome

    def baseline(self) -> dict[str, int]:
        files: dict[str, int] = json.loads(Path(BASELINE).read_text(encoding="utf-8"))["files"]
        return files


class _Given:
    def a_repo_with(self, scenario: Scenario, *, files: dict[str, str]) -> None:
        scenario.write(files)
        scenario.commit()

    def a_repo_with_bytes(self, scenario: Scenario, *, files: dict[str, bytes]) -> None:
        for name, data in files.items():
            Path(name).write_bytes(data)
        scenario.commit()

    def an_adopted_repo_with(self, scenario: Scenario, *, files: dict[str, str]) -> None:
        scenario.write(files)
        scenario.git("add", "-A")
        scenario.run_check("--init")
        scenario.commit()

    def a_staged_edit(self, scenario: Scenario, *, path: str, text: str) -> None:
        scenario.write({path: text})
        scenario.git("add", "-A")

    def a_committed_edit(self, scenario: Scenario, *, path: str, text: str) -> None:
        scenario.write({path: text})
        scenario.commit()

    def a_staged_rename(self, scenario: Scenario, *, source: str, target: str) -> None:
        scenario.git("mv", source, target)

    def a_staged_rewrite_under_a_new_name(
        self, scenario: Scenario, *, source: str, target: str, text: str
    ) -> None:
        scenario.git("rm", "-q", source)
        self.a_staged_edit(scenario, path=target, text=text)

    def a_staged_deletion(self, scenario: Scenario, *, path: str) -> None:
        scenario.git("rm", "-q", path)

    def a_baseline_raised_by_hand(self, scenario: Scenario, *, counts: dict[str, int]) -> None:
        self.a_staged_edit(scenario, path=BASELINE, text=json.dumps({"files": counts}))

    def a_baseline_lowered_by_hand(self, scenario: Scenario, *, counts: dict[str, int]) -> None:
        self.a_staged_edit(scenario, path=BASELINE, text=json.dumps({"files": counts}))

    def a_feature_branch_that_raised_the_baseline(
        self, scenario: Scenario, *, path: str, text: str, counts: dict[str, int]
    ) -> None:
        clone = scenario.tmp_path / "clone"
        scenario.git("clone", "-q", str(Path.cwd()), str(clone))
        scenario.monkeypatch.chdir(clone)
        scenario.git("checkout", "-q", "-b", "feature")
        scenario.write({path: text, BASELINE: json.dumps({"files": counts})})
        scenario.commit()


class _When:
    def the_ban_is_adopted(self, scenario: Scenario) -> None:
        scenario.run_check("--init")

    def the_check_runs(self, scenario: Scenario) -> None:
        scenario.run_check()

    def the_check_runs_in_ci(self, scenario: Scenario) -> None:
        scenario.monkeypatch.setenv("CI", "true")
        scenario.run_check()


class _Then:
    def the_check_passed(self, scenario: Scenario) -> None:
        assert scenario.outcome == Outcome(0, ""), scenario.outcome.output

    def the_check_failed(self, scenario: Scenario, *, saying: str) -> None:
        assert scenario.outcome.code == 1
        assert saying in scenario.outcome.output, scenario.outcome.output

    def the_new_comments_were_marked(
        self, scenario: Scenario, *, marked: list[str], unmarked: list[str]
    ) -> None:
        self.the_check_failed(scenario, saying="Rationale")
        for comment in marked:
            assert f"NEW {comment}" in scenario.outcome.output, scenario.outcome.output
        for comment in unmarked:
            assert f"NEW {comment}" not in scenario.outcome.output
            assert comment in scenario.outcome.output

    def the_baseline_counted(self, scenario: Scenario, *, counts: dict[str, int]) -> None:
        assert scenario.baseline() == counts

    def the_comments_were_on(self, scenario: Scenario, *, path: str, lines: list[int]) -> None:
        found = comments_in(Path(path))
        assert [comment.line for comment in found] == lines, found

    def the_next_commit_passed(self, scenario: Scenario) -> None:
        scenario.git("add", "-A")
        assert scenario.run_check() == Outcome(0, ""), scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
