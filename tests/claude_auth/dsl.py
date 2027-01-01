import os
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

ACTION = Path(__file__).resolve().parents[2] / ".github" / "actions" / "run-agent"
SCRIPT = ACTION / "claude-auth.sh"
AGENT_ENV = ACTION / "agent-env.sh"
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
    agent_env: dict[str, str] = field(default_factory=dict)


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

    def it_will_run_the_agent_with(self, repo: Repo, mode: str) -> None:
        repo.env["CLAUDE_AUTH_MODE"] = mode
        if "CLAUDE_CODE_OAUTH_TOKEN" in repo.env:
            repo.env["OAUTH_TOKEN"] = repo.env["CLAUDE_CODE_OAUTH_TOKEN"]
        repo.env["ANTHROPIC_IDENTITY_TOKEN_FILE"] = "/tmp/oidc-token"

    def it_will_have_a_stray_api_key(self, repo: Repo) -> None:
        repo.env["ANTHROPIC_API_KEY"] = "sk-ant-api03-Stray_Key-456"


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

    def the_agent_starts(self, repo: Repo) -> None:
        done = subprocess.run(
            ["bash", "-c", 'set -u; source "$1"; env -0', "_", str(AGENT_ENV)],
            env={"PATH": os.environ["PATH"], **repo.env},
            capture_output=True,
            text=True,
            check=False,
        )
        repo.code, repo.error = done.returncode, done.stderr
        repo.agent_env = dict(
            entry.split("=", 1) for entry in done.stdout.split("\0") if "=" in entry
        )


class _Then:
    def it_used(self, repo: Repo, mode: str) -> None:
        assert (repo.code, repo.output, repo.error) == (0, f"{mode}\n", "")

    def it_failed_saying(self, repo: Repo, text: str) -> None:
        assert repo.code != 0
        assert repo.output == ""
        assert text in repo.error

    def it_never_printed_the_token(self, repo: Repo) -> None:
        assert "sk-ant-" not in repo.output + repo.error

    def its_commands_get_a_scrubbed_environment(self, repo: Repo) -> None:
        assert repo.code == 0, repo.error
        assert repo.agent_env.get("CLAUDE_CODE_SUBPROCESS_ENV_SCRUB") == "1"

    def the_agent_holds_only(self, repo: Repo, *names: str) -> None:
        held = {
            name
            for name in (
                "CLAUDE_CODE_OAUTH_TOKEN",
                "OAUTH_TOKEN",
                "ANTHROPIC_API_KEY",
                "ANTHROPIC_AUTH_TOKEN",
                "ANTHROPIC_IDENTITY_TOKEN_FILE",
                *FEDERATION,
            )
            if name in repo.agent_env
        }
        assert held == set(names)
        assert all(repo.agent_env[name] == repo.env[name] for name in names)


given = _Given()
when = _When()
then = _Then()
