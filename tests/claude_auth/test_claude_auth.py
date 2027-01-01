import pytest

from tests.claude_auth.dsl import FEDERATION, given, then, when


def test_when_a_repo_chose_nothing_it_uses_the_subscription_token() -> None:
    repo = given.a_repo()
    given.it_will_have_federation_secrets(repo)
    given.it_will_have_a_subscription_token(repo)
    when.the_credential_is_resolved(repo)
    then.it_used(repo, "oauth-token")


def test_when_the_repo_variable_is_empty_it_uses_the_subscription_token() -> None:
    repo = given.a_repo()
    given.it_will_choose(repo, "")
    given.it_will_have_federation_secrets(repo)
    given.it_will_have_a_subscription_token(repo)
    when.the_credential_is_resolved(repo)
    then.it_used(repo, "oauth-token")


def test_when_a_repo_chose_nothing_and_has_no_subscription_token_it_fails() -> None:
    repo = given.a_repo()
    given.it_will_have_federation_secrets(repo)
    when.the_credential_is_resolved(repo)
    then.it_failed_saying(repo, "the CLAUDE_CODE_OAUTH_TOKEN secret is not set")


def test_when_a_repo_chose_federation_it_uses_federation() -> None:
    repo = given.a_repo()
    given.it_will_choose(repo, "federation")
    given.it_will_have_federation_secrets(repo)
    given.it_will_have_a_subscription_token(repo)
    when.the_credential_is_resolved(repo)
    then.it_used(repo, "federation")


def test_when_a_repo_chose_the_subscription_token_it_uses_it() -> None:
    repo = given.a_repo()
    given.it_will_choose(repo, "oauth-token")
    given.it_will_have_federation_secrets(repo)
    given.it_will_have_a_subscription_token(repo)
    when.the_credential_is_resolved(repo)
    then.it_used(repo, "oauth-token")
    then.it_never_printed_the_token(repo)


def test_when_the_subscription_token_secret_is_missing_it_fails() -> None:
    repo = given.a_repo()
    given.it_will_choose(repo, "oauth-token")
    given.it_will_have_federation_secrets(repo)
    when.the_credential_is_resolved(repo)
    then.it_failed_saying(repo, "the CLAUDE_CODE_OAUTH_TOKEN secret is not set")


@pytest.mark.parametrize(
    "missing",
    [
        "ANTHROPIC_FEDERATION_RULE_ID",
        "ANTHROPIC_ORGANIZATION_ID",
        "ANTHROPIC_SERVICE_ACCOUNT_ID",
        "ANTHROPIC_WORKSPACE_ID",
    ],
)
def test_when_a_federation_secret_is_missing_it_fails_naming_it(missing: str) -> None:
    repo = given.a_repo()
    given.it_will_choose(repo, "federation")
    given.it_will_have_federation_secrets(repo, except_for=missing)
    when.the_credential_is_resolved(repo)
    then.it_failed_saying(repo, missing)


def test_when_the_choice_is_unknown_it_fails() -> None:
    repo = given.a_repo()
    given.it_will_choose(repo, "api-key")
    given.it_will_have_federation_secrets(repo)
    when.the_credential_is_resolved(repo)
    then.it_failed_saying(repo, "unknown CLAUDE_AUTH 'api-key'")


@pytest.mark.parametrize(
    ("mode", "held"),
    [
        ("oauth-token", {"CLAUDE_CODE_OAUTH_TOKEN": "sk-ant-oat01-Fake_Token-123"}),
        (
            "federation",
            {
                "ANTHROPIC_IDENTITY_TOKEN_FILE": "/tmp/oidc-token",
                **{name: f"{name.lower()}-value" for name in FEDERATION},
            },
        ),
    ],
)
def test_the_agent_gets_only_its_credential_and_scrubs_it_from_its_commands(
    mode: str, held: dict[str, str]
) -> None:
    repo = given.a_repo()
    given.the_agent_step_will_get_every_credential(repo, mode)
    when.the_agent_starts(repo)
    then.claude_code_was_told_to_scrub_its_commands(repo)
    then.claude_code_holds_only(repo, held)


def test_the_agent_step_sets_the_scrub_before_claude_code_starts() -> None:
    then.the_agent_step_starts_claude_code_after_its_env()
