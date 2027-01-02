from pathlib import Path

import pytest

from tests.review_check.dsl import PR_HEAD, REVIEWED_HEAD, given, then, when


def test_a_review_that_needs_no_changes_passes_the_check_on_the_commit_it_left(
    tmp_path: Path,
) -> None:
    pr = given.a_pr(tmp_path)
    when.the_review_ends(pr, "review-ready", "fixed")
    then.the_check_passed_on(pr, REVIEWED_HEAD, "The review passed: fixed")


def test_a_passed_review_that_left_no_commit_passes_the_check_on_the_pr_head(
    tmp_path: Path,
) -> None:
    pr = given.a_pr(tmp_path)
    when.the_review_ends(pr, "review-ready", reviewed_head="")
    then.the_check_passed_on(pr, PR_HEAD, "The review passed")


def test_a_review_that_requires_changes_fails_the_check_on_the_commit_it_left(
    tmp_path: Path,
) -> None:
    pr = given.a_pr(tmp_path)
    when.the_review_ends(pr, "review-blocked", "changes-required")
    then.the_check_failed_on(pr, REVIEWED_HEAD, "The review requires changes")


def test_a_failed_review_fails_the_check_on_the_pr_head(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    when.the_review_ends(pr, "failure", "the agent failed: usage limit reached")
    then.the_check_failed_on(
        pr, PR_HEAD, "The review failed: the agent failed: usage limit reached"
    )


def test_a_review_that_did_not_finish_fails_the_check_on_the_pr_head(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    when.the_review_ends(pr, "")
    then.the_check_failed_on(pr, PR_HEAD, "The review didn't finish")


def test_when_the_check_cannot_be_posted_it_fails_with_the_error(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    given.github_will_fail(pr, "gh: Forbidden (HTTP 403)")
    when.the_review_ends(pr, "review-ready", "good-as-is")
    then.it_failed_with(pr, "gh: Forbidden (HTTP 403)")


def test_a_push_to_a_head_the_review_checked_is_already_reviewed(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    given.its_head_has_checks(pr, "github-actions")
    when.a_push_asks_for_a_review(pr)
    then.the_head_was(pr, reviewed=True)


def test_a_push_to_a_head_whose_check_failed_is_already_reviewed(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    given.its_head_has_checks(pr, "github-actions", conclusion="failure")
    when.a_push_asks_for_a_review(pr)
    then.the_head_was(pr, reviewed=True)


def test_a_push_to_a_head_without_the_check_needs_a_review(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    when.a_push_asks_for_a_review(pr)
    then.the_head_was(pr, reviewed=False)


def test_a_check_of_that_name_from_another_app_does_not_count(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    given.its_head_has_checks(pr, "some-other-app")
    when.a_push_asks_for_a_review(pr)
    then.the_head_was(pr, reviewed=False)


def test_when_the_head_cannot_be_read_it_fails_with_the_error(tmp_path: Path) -> None:
    pr = given.a_pr(tmp_path)
    given.github_will_fail(pr, "gh: Server Error (HTTP 502)")
    when.a_push_asks_for_a_review(pr)
    then.it_failed_with(pr, "gh: Server Error (HTTP 502)")


def test_however_a_review_ends_its_run_goes_on_to_the_check() -> None:
    then.the_check_job_runs_however_the_review_ends()


def test_the_run_posts_the_check_from_what_the_review_published() -> None:
    then.the_check_job_posts_what_the_review_published()


def test_the_cloud_review_agent_gets_no_mutation_run_installed() -> None:
    then.the_review_agent_starts_without_the_mutation_run()


@pytest.mark.parametrize(
    "caller",
    [
        ".github/workflows/agent-review-caller.yml",
        "templates/python/.github/workflows/agent-review.yml",
    ],
    ids=["hub", "child-template"],
)
def test_a_repo_reviews_pushes_and_lets_the_run_post_the_check(caller: str) -> None:
    then.the_caller_reviews_pushes_and_may_post_the_check(caller)
