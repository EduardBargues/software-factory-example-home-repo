from pathlib import Path

from tests.new_factory_repo.dsl import GITHUB_ACTIONS, given, then, when


def test_when_a_repo_is_created_it_is_set_to_delete_merged_branches(tmp_path: Path) -> None:
    hub = given.a_hub_with_a_fake_github(tmp_path)
    when.a_repo_creation_is_rehearsed(hub, owner="acme")
    then.the_new_repo_would_delete_merged_branches(hub, "acme/new-child")
    then.nothing_on_github_was_changed(hub)


def test_when_a_repo_is_created_it_has_the_labels_the_merge_step_applies(tmp_path: Path) -> None:
    hub = given.a_hub_with_a_fake_github(tmp_path)
    when.a_repo_is_created(hub, owner="acme")
    then.the_new_repo_has_the_labels(hub, "acme/new-child", "factory-merged", "sample-me")


def test_when_a_repo_is_created_its_main_requires_the_review_check(tmp_path: Path) -> None:
    hub = given.a_hub_with_a_fake_github(tmp_path)
    when.a_repo_is_created(hub, owner="acme")
    then.the_new_repo_requires_on_main(
        hub, ("brakes", None), ("tests / gaps", None), ("review / verdict", GITHUB_ACTIONS)
    )
