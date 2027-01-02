import json
import os
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "new-factory-repo.sh"

FAKE_TOOLS = {
    "gh": 'echo "$*" >>"$GH_CALLS"\n'
    'case "$*" in *branches/main/protection*) cat >"$GH_PROTECTION" ;; esac\n'
    '[ "$1 $2" != "repo view" ]\n',
    "uv": "exit 0\n",
    "git": "echo hub-commit\n",
    "stat": "echo 644\n",
}


GITHUB_ACTIONS = 15368


@dataclass
class Hub:
    root: Path
    code: int = 0
    output: str = ""
    gh_calls: list[str] = field(default_factory=list)

    def required_checks(self) -> list[tuple[str, int | None]]:
        protection = json.loads((self.root / "protection.json").read_text(encoding="utf-8"))
        checks = protection["required_status_checks"]["checks"]
        return [(check["context"], check.get("app_id")) for check in checks]


class _Given:
    def a_hub_with_a_fake_github(self, tmp_path: Path) -> Hub:
        (tmp_path / "bin").mkdir()
        for name, body in FAKE_TOOLS.items():
            tool = tmp_path / "bin" / name
            tool.write_text(f"#!/bin/sh\n{body}", encoding="utf-8")
            tool.chmod(0o755)
        return Hub(tmp_path)


class _When:
    def a_repo_is_created(self, hub: Hub, *, owner: str) -> None:
        self._run(hub, owner)

    def a_repo_creation_is_rehearsed(self, hub: Hub, *, owner: str) -> None:
        self._run(hub, owner, "--dry-run")

    def _run(self, hub: Hub, owner: str, *flags: str) -> None:
        calls = hub.root / "gh-calls"
        calls.touch()
        done = subprocess.run(
            [
                "bash",
                str(SCRIPT),
                "new-child",
                "--stack",
                "python",
                "--owner",
                owner,
                "--dir",
                str(hub.root / "new-child"),
                *flags,
            ],
            env={
                "PATH": f"{hub.root / 'bin'}{os.pathsep}{os.environ['PATH']}",
                "HOME": str(hub.root),
                "GH_TOKEN": "fake",
                "GH_CALLS": str(calls),
                "GH_PROTECTION": str(hub.root / "protection.json"),
            },
            capture_output=True,
            text=True,
            check=False,
        )
        hub.code, hub.output = done.returncode, done.stdout + done.stderr
        hub.gh_calls = calls.read_text(encoding="utf-8").splitlines()


class _Then:
    def the_new_repo_would_delete_merged_branches(self, hub: Hub, repo: str) -> None:
        assert hub.code == 0, hub.output
        planned = hub.output.splitlines()
        setting = f"+ gh api -X PATCH repos/{repo} -F delete_branch_on_merge=true --silent"
        assert setting in planned, hub.output
        created = next(i for i, line in enumerate(planned) if line.startswith("+ gh repo create"))
        assert planned.index(setting) > created

    def the_new_repo_requires_on_main(self, hub: Hub, *checks: tuple[str, int | None]) -> None:
        assert hub.code == 0, hub.output
        assert hub.required_checks() == list(checks)

    def the_new_repo_has_the_labels(self, hub: Hub, repo: str, *labels: str) -> None:
        assert hub.code == 0, hub.output
        created = [call.split() for call in hub.gh_calls if call.startswith("label create ")]
        names = [call[2] for call in created if call[3:5] == ["--repo", repo]]
        assert set(labels) <= set(names), hub.gh_calls

    def nothing_on_github_was_changed(self, hub: Hub) -> None:
        assert hub.gh_calls == ["repo view acme/new-child"]


given = _Given()
when = _When()
then = _Then()
