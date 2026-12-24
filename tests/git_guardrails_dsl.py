import json
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETTINGS = ROOT / ".claude" / "settings.json"
BLOCKED = 2


@dataclass
class Checkout:
    root: Path
    code: int = 0
    message: str = ""

    def env(self) -> dict[str, str]:
        return {
            "PATH": f"{Path(sys.executable).parent}{os.pathsep}{os.environ['PATH']}",
            "HOME": str(self.root),
            "CLAUDE_PROJECT_DIR": str(ROOT),
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.com",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.com",
        }

    def git(self, *args: str) -> None:
        subprocess.run(
            ["git", *args], cwd=self.root, env=self.env(), capture_output=True, check=True
        )


def configured_hook() -> str:
    entries = json.loads(SETTINGS.read_text(encoding="utf-8"))["hooks"]["PreToolUse"]
    commands = [
        hook["command"]
        for entry in entries
        if "Bash" in entry["matcher"].split("|")
        for hook in entry["hooks"]
        if "git-guardrails" in hook["command"]
    ]
    assert len(commands) == 1
    return str(commands[0])


class _Given:
    def a_checkout_on(self, tmp_path: Path, branch: str, *, default: str = "main") -> Checkout:
        checkout = Checkout(tmp_path)
        checkout.git("init", "--quiet", "-b", default)
        checkout.git("commit", "--quiet", "--allow-empty", "-m", "start")
        checkout.git("update-ref", f"refs/remotes/origin/{default}", "HEAD")
        checkout.git("symbolic-ref", "refs/remotes/origin/HEAD", f"refs/remotes/origin/{default}")
        if branch != default:
            checkout.git("switch", "--quiet", "-c", branch)
        return checkout


class _When:
    def the_agent_runs(self, checkout: Checkout, command: str, *, project: Path = ROOT) -> None:
        event = {"cwd": str(checkout.root), "tool_input": {"command": command}}
        done = subprocess.run(
            ["sh", "-c", configured_hook()],
            input=json.dumps(event),
            cwd=checkout.root,
            env={**checkout.env(), "CLAUDE_PROJECT_DIR": str(project)},
            capture_output=True,
            text=True,
            check=False,
        )
        checkout.code, checkout.message = done.returncode, done.stderr


class _Then:
    def it_was_allowed(self, checkout: Checkout) -> None:
        assert (checkout.code, checkout.message) == (0, "")

    def it_was_blocked(self, checkout: Checkout, *, saying: str) -> None:
        assert checkout.code == BLOCKED, checkout.message
        assert "nothing ran" in checkout.message
        assert saying in checkout.message


given = _Given()
when = _When()
then = _Then()
