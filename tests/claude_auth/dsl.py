import os
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

SCRIPT = (
    Path(__file__).resolve().parents[2] / ".github" / "actions" / "run-agent" / "claude-auth.sh"
)
FEDERATION = (
    "ANTHROPIC_FEDERATION_RULE_ID",
    "ANTHROPIC_ORGANIZATION_ID",
    "ANTHROPIC_SERVICE_ACCOUNT_ID",
    "ANTHROPIC_WORKSPACE_ID",
)


@dataclass
class Repo:
    env: dict[str, str] = field(default_factory=dict)
    code: int = 0
    output: str = ""
    error: str = ""


class _Given:
    def a_repo(self) -> Repo:
        return Repo()

    def it_will_choose(self, repo: Repo, choice: str) -> None:
        repo.env["CLAUDE_AUTH"] = choice

    def it_will_have_federation_secrets(self, repo: Repo, *, except_for: str = "") -> None:
        repo.env.update(
            {name: f"{name.lower()}-value" for name in FEDERATION if name != except_for}
        )

    def it_will_have_a_subscription_token(self, repo: Repo) -> None:
        repo.env["CLAUDE_CODE_OAUTH_TOKEN"] = "sk-ant-oat01-Fake_Token-123"


class _When:
    def the_credential_is_resolved(self, repo: Repo) -> None:
        done = subprocess.run(
            ["bash", str(SCRIPT)],
            env={"PATH": os.environ["PATH"], **repo.env},
            capture_output=True,
            text=True,
            check=False,
        )
        repo.code, repo.output, repo.error = done.returncode, done.stdout, done.stderr


class _Then:
    def it_used(self, repo: Repo, mode: str) -> None:
        assert (repo.code, repo.output, repo.error) == (0, f"{mode}\n", "")

    def it_failed_saying(self, repo: Repo, text: str) -> None:
        assert repo.code != 0
        assert repo.output == ""
        assert text in repo.error

    def it_never_printed_the_token(self, repo: Repo) -> None:
        assert "sk-ant-" not in repo.output + repo.error


given = _Given()
when = _When()
then = _Then()
