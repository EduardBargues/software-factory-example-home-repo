from pathlib import Path

from tests.ignored_installs.dsl import given, then, when


def test_the_npm_installs_of_a_review_run_leave_the_home_repo_checkout_clean(
    tmp_path: Path,
) -> None:
    checkout = given.the_home_repo(tmp_path)

    when.git_is_asked_about_every_npm_install(checkout)

    then.the_checkout_stays_clean(checkout)


def test_the_npm_installs_stay_ignored_in_a_copy_of_the_home_repo_without_git(
    tmp_path: Path,
) -> None:
    checkout = given.a_copy_of_the_home_repo_without_git(tmp_path)

    when.git_is_asked_about_every_npm_install(checkout)

    then.the_checkout_stays_clean(checkout)


def test_an_npm_install_that_is_a_link_stays_ignored(tmp_path: Path) -> None:
    checkout = given.a_copy_of_the_home_repo_without_git(tmp_path)
    given.every_npm_install_is_a_link(checkout, tmp_path)

    when.git_is_asked_about_every_npm_install_link(checkout)

    then.the_checkout_stays_clean(checkout)
