from tests.ignored_installs.dsl import given, then, when


def test_the_npm_installs_of_a_review_run_leave_the_home_repo_checkout_clean() -> None:
    checkout = given.the_home_repo()

    when.a_review_run_installs_every_npm_lockfile(checkout)

    then.the_checkout_stays_clean(checkout)
