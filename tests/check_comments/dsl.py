import json
import re
from pathlib import Path

from checks.common.check_comments import main
from tests.workdir import Outcome, Scenario

BASELINE = ".comment-baseline.json"


def run_check(scenario: Scenario, *args: str) -> Outcome:
    scenario.run(main, list(args))
    return scenario.outcome


def baseline_counts() -> dict[str, int]:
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

    def a_repo_with_an_empty_baseline(self, scenario: Scenario, *, files: dict[str, str]) -> None:
        scenario.write({**files, BASELINE: json.dumps({"files": {}})})
        scenario.commit()

    def an_adopted_repo_with(self, scenario: Scenario, *, files: dict[str, str]) -> None:
        scenario.write(files)
        scenario.git("add", "-A")
        run_check(scenario, "--init")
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

    def a_baseline_edited_by_hand(self, scenario: Scenario, *, counts: dict[str, int]) -> None:
        self.a_staged_edit(scenario, path=BASELINE, text=json.dumps({"files": counts}))

    def a_feature_branch_that_raised_the_baseline(
        self, scenario: Scenario, *, path: str, text: str, counts: dict[str, int]
    ) -> None:
        scenario.start_feature_branch_in_a_clone()
        scenario.write({path: text, BASELINE: json.dumps({"files": counts})})
        scenario.commit()


class _When:
    def the_ban_is_adopted(self, scenario: Scenario) -> None:
        run_check(scenario, "--init")

    def the_check_runs(self, scenario: Scenario) -> None:
        run_check(scenario)

    def the_check_runs_in_ci(self, scenario: Scenario) -> None:
        scenario.monkeypatch.setenv("CI", "true")
        run_check(scenario)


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
        assert baseline_counts() == counts

    def the_comments_were_on(self, scenario: Scenario, *, path: str, lines: list[int]) -> None:
        listed = re.findall(rf"{re.escape(path)}:(\d+)  ", scenario.outcome.output)
        assert [int(line) for line in listed] == lines, scenario.outcome.output
        assert scenario.outcome.code == (1 if lines else 0), scenario.outcome.output

    def the_next_commit_passed(self, scenario: Scenario) -> None:
        scenario.git("add", "-A")
        assert run_check(scenario) == Outcome(0, ""), scenario.outcome.output


given = _Given()
when = _When()
then = _Then()
