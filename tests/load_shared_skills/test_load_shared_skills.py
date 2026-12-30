from pathlib import Path

import pytest

from tests.load_shared_skills.dsl import HOME_REPO, given, then, when


@pytest.mark.parametrize("repository", [HOME_REPO, HOME_REPO.lower()])
def test_the_home_repo_keeps_its_own_skills(tmp_path: Path, repository: str) -> None:
    run = given.a_run_in(tmp_path, repository)

    when.it_loads_the_shared_skills(run)

    then.the_skill_is(run, "the PR's own")


def test_a_child_repo_gets_the_released_skills(tmp_path: Path) -> None:
    run = given.a_run_in(tmp_path, "acme/shop")

    when.it_loads_the_shared_skills(run)

    then.the_skill_is(run, "released")
