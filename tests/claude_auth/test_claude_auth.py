import pytest

from tests.claude_auth.dsl import given, then, when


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
