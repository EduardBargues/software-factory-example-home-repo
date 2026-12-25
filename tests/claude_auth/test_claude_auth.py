import pytest

from tests.claude_auth.dsl import given, then, when


def test_when_a_repo_chose_nothing_it_uses_federation() -> None:
    repo = given.a_repo()
    given.it_has_federation_secrets(repo)
    when.the_credential_is_resolved(repo)
    then.it_uses(repo, "federation")


def test_when_a_repo_chose_federation_it_uses_federation() -> None:
    repo = given.a_repo()
    given.it_chose(repo, "federation")
    given.it_has_federation_secrets(repo)
    given.it_has_a_subscription_token(repo)
    when.the_credential_is_resolved(repo)
    then.it_uses(repo, "federation")


def test_when_a_repo_chose_the_subscription_token_it_uses_it() -> None:
    repo = given.a_repo()
    given.it_chose(repo, "oauth-token")
    given.it_has_federation_secrets(repo)
    given.it_has_a_subscription_token(repo)
    when.the_credential_is_resolved(repo)
    then.it_uses(repo, "oauth-token")
    then.it_never_prints_the_token(repo)


def test_when_the_subscription_token_secret_is_missing_it_fails() -> None:
    repo = given.a_repo()
    given.it_chose(repo, "oauth-token")
    given.it_has_federation_secrets(repo)
    when.the_credential_is_resolved(repo)
    then.it_fails_saying(repo, "the CLAUDE_CODE_OAUTH_TOKEN secret is not set")


@pytest.mark.parametrize("missing", ["ANTHROPIC_FEDERATION_RULE_ID", "ANTHROPIC_WORKSPACE_ID"])
def test_when_a_federation_secret_is_missing_it_fails_naming_it(missing: str) -> None:
    repo = given.a_repo()
    given.it_has_federation_secrets(repo, except_for=missing)
    when.the_credential_is_resolved(repo)
    then.it_fails_saying(repo, missing)


def test_when_the_choice_is_unknown_it_fails() -> None:
    repo = given.a_repo()
    given.it_chose(repo, "api-key")
    given.it_has_federation_secrets(repo)
    when.the_credential_is_resolved(repo)
    then.it_fails_saying(repo, "unknown CLAUDE_AUTH 'api-key'")
