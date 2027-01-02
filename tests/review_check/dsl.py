import json
import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

HUB = Path(__file__).resolve().parents[2]
ACTION = HUB / ".github" / "actions" / "review-check"
REPO = "acme/app"
PR_HEAD = "a" * 40
REVIEWED_HEAD = "b" * 40
RUN_URL = "https://github.com/acme/app/actions/runs/9"
LOOKUP = f"repos/{REPO}/commits/{PR_HEAD}/check-runs?check_name=review%20%2F%20verdict"
FAKE_GH = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

root = Path(os.environ["FAKE_GH_ROOT"])
args = sys.argv[1:]
if (root / "error").exists():
    sys.exit((root / "error").read_text())
with (root / "calls.jsonl").open("a") as log:
    log.write(json.dumps(args) + "\\n")
if args == ["api", os.environ["FAKE_GH_LOOKUP"]]:
    runs = json.loads((root / "runs.json").read_text())
    print(json.dumps({"total_count": len(runs), "check_runs": runs}))
elif args[:4] != ["api", "--method", "POST", os.environ["FAKE_GH_POSTS"]]:
    sys.exit(f"unexpected gh call: {args}")
"""


def _job(workflow: str, name: str) -> str:
    [_, after] = (HUB / workflow).read_text(encoding="utf-8").split(f"\n  {name}:\n")
    return re.split(r"\n(?=  [\w-]+:\n)", after)[0]


@dataclass
class Pr:
    root: Path
    code: int = 0
    output: str = ""
    error: str = ""

    def calls(self) -> list[list[str]]:
        log = self.root / "calls.jsonl"
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []

    def posted(self) -> dict[str, str]:
        [call] = [call for call in self.calls() if "--method" in call]
        assert call[:4] == ["api", "--method", "POST", f"repos/{REPO}/check-runs"]
        fields = [call[i + 1] for i, arg in enumerate(call) if arg == "-f"]
        return dict(field.split("=", 1) for field in fields)


class _Given:
    def a_pr(self, tmp_path: Path) -> Pr:
        gh = tmp_path / "bin" / "gh"
        gh.parent.mkdir()
        gh.write_text(FAKE_GH, encoding="utf-8")
        gh.chmod(0o755)
        (tmp_path / "runs.json").write_text("[]", encoding="utf-8")
        return Pr(tmp_path)

    def its_head_has_checks(self, pr: Pr, *apps: str, conclusion: str = "success") -> None:
        runs = [
            {"name": "review / verdict", "conclusion": conclusion, "app": {"slug": app}}
            for app in apps
        ]
        (pr.root / "runs.json").write_text(json.dumps(runs), encoding="utf-8")

    def github_will_fail(self, pr: Pr, error: str) -> None:
        (pr.root / "error").write_text(error, encoding="utf-8")


class _When:
    def _run(self, pr: Pr, script: str, *args: str, env: dict[str, str]) -> None:
        done = subprocess.run(
            ["bash", str(ACTION / script), REPO, *args],
            env={
                "PATH": f"{pr.root / 'bin'}{os.pathsep}{os.environ['PATH']}",
                "FAKE_GH_ROOT": str(pr.root),
                "FAKE_GH_LOOKUP": LOOKUP,
                "FAKE_GH_POSTS": f"repos/{REPO}/check-runs",
                **env,
            },
            capture_output=True,
            text=True,
            check=False,
        )
        pr.code, pr.output, pr.error = done.returncode, done.stdout, done.stderr

    def the_review_ends(
        self, pr: Pr, outcome: str, detail: str = "", *, reviewed_head: str = REVIEWED_HEAD
    ) -> None:
        env = {"OUTCOME": outcome, "DETAIL": detail, "REVIEWED_HEAD": reviewed_head}
        self._run(pr, "post.sh", PR_HEAD, RUN_URL, env=env)

    def a_push_asks_for_a_review(self, pr: Pr) -> None:
        self._run(pr, "find.sh", PR_HEAD, env={})


class _Then:
    def the_review_agent_starts_without_the_mutation_run(self) -> None:
        job = _job(".github/workflows/agent-review.yml", "review")
        assert "run-agent@v0" in job
        assert "mutation" not in job
        assert "mutmut" not in job

    def the_check_job_runs_however_the_review_ends(self) -> None:
        job = _job(".github/workflows/agent-review.yml", "check")
        assert "needs: [reviewed, prepare, review, publish]\n" in job
        assert (
            "if: always() && needs.reviewed.result == 'success' "
            "&& needs.reviewed.outputs.reviewed != 'true'\n"
        ) in job
        assert "checks: write\n" in job

    def the_check_job_posts_what_the_review_published(self) -> None:
        job = _job(".github/workflows/agent-review.yml", "check")
        action = (ACTION / "action.yml").read_text(encoding="utf-8")
        assert (
            "uses: EduardBargues/software-factory-example-home-repo/.github/actions/review-check@"
            in job
        )
        for name, value, env in [
            ("pr-head", "github.event.pull_request.head.sha", "PR_HEAD"),
            ("outcome", "needs.publish.outputs.outcome", "OUTCOME"),
            ("detail", "needs.publish.outputs.verdict", "DETAIL"),
            ("reviewed-head", "needs.publish.outputs.head", "REVIEWED_HEAD"),
        ]:
            assert f"{name}: ${{{{ {value} }}}}\n" in job
            assert f"{env}: ${{{{ inputs.{name} }}}}\n" in action

    def the_caller_reviews_pushes_and_may_post_the_check(self, caller: str) -> None:
        text = (HUB / caller).read_text(encoding="utf-8")
        assert re.search(r"^    types: \[.*\bsynchronize\b.*\]$", text, re.MULTILINE)
        assert "checks: write\n" in _job(caller, "review")

    def the_check_passed_on(self, pr: Pr, head: str, title: str) -> None:
        assert pr.code == 0, pr.error
        assert pr.posted() == {
            "name": "review / verdict",
            "head_sha": head,
            "status": "completed",
            "conclusion": "success",
            "details_url": RUN_URL,
            "output[title]": title,
            "output[summary]": title,
        }

    def the_check_failed_on(self, pr: Pr, head: str, title: str) -> None:
        assert pr.code == 0, pr.error
        posted = pr.posted()
        summary = posted.pop("output[summary]")
        assert posted == {
            "name": "review / verdict",
            "head_sha": head,
            "status": "completed",
            "conclusion": "failure",
            "details_url": RUN_URL,
            "output[title]": title,
        }
        assert summary.startswith(f"{title}. The PR can't merge until a review passes.")
        assert "add the `agent:review` label again" in summary

    def the_head_was(self, pr: Pr, *, reviewed: bool) -> None:
        assert (pr.code, pr.error) == (0, "")
        assert pr.output == f"reviewed={str(reviewed).lower()}\n"

    def it_failed_with(self, pr: Pr, error: str) -> None:
        assert pr.code != 0
        assert error in pr.error


given = _Given()
when = _When()
then = _Then()
