from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Literal

import pytest

from tests.protected_paths.dsl import HOME_REPO_MARK, Repo, given, then, when

FILES: Mapping[str, str | None] = {
    ".github/workflows/ci.yml": "x\n",
    "CODING_STANDARDS.md": "# rules\n",
    "src/app.py": "x = 1\n",
}


@pytest.fixture
def factory_repo(tmp_path: Path) -> Repo:
    repo = given.a_repo(tmp_path, FILES)
    given.a_factory_run_has_the_brakes(repo)
    return repo


@pytest.mark.parametrize(
    ("path", "text"),
    [
        ("src/ruff.toml", "[lint]\n"),
        ("CODING_STANDARDS.md", "# weaker rules\n"),
        ("CODING_STANDARDS.md", None),
    ],
    ids=["add", "change", "delete"],
)
def test_when_the_agent_commits_a_protected_path_it_is_refused(
    factory_repo: Repo, path: str, text: str | None
) -> None:
    when.a_commit_is_made(factory_repo, {path: text})
    then.the_commit_was_refused_naming(factory_repo, path)


def test_when_the_agent_renames_a_protected_path_it_is_refused(factory_repo: Repo) -> None:
    when.a_rename_is_committed(factory_repo, "CODING_STANDARDS.md", "rules.md")
    then.the_commit_was_refused_naming(factory_repo, "CODING_STANDARDS.md")


def test_when_the_agent_renames_a_protected_path_to_another_both_are_named(
    factory_repo: Repo,
) -> None:
    when.a_rename_is_committed(factory_repo, "CODING_STANDARDS.md", "mypy.ini")
    then.the_commit_was_refused_naming(factory_repo, "CODING_STANDARDS.md", "mypy.ini")


def test_when_the_agent_commits_several_protected_paths_each_is_named(factory_repo: Repo) -> None:
    when.a_commit_is_made(
        factory_repo,
        {"CODING_STANDARDS.md": "x\n", ".github/workflows/ci.yml": "y\n", "src/app.py": "x = 2\n"},
    )
    then.the_commit_was_refused_naming(
        factory_repo, ".github/workflows/ci.yml", "CODING_STANDARDS.md"
    )


def test_when_the_agent_commits_only_app_code_the_brakes_run(factory_repo: Repo) -> None:
    when.a_commit_is_made(factory_repo, {"src/app.py": "x = 2\n"})
    then.the_commit_was_made_through_the_brakes(factory_repo)


def test_when_a_changed_protected_path_is_not_in_the_commit_the_brakes_run(
    factory_repo: Repo,
) -> None:
    when.a_commit_leaves_unstaged(
        factory_repo, {"src/app.py": "x = 2\n"}, {"CODING_STANDARDS.md": "# draft\n"}
    )
    then.the_commit_was_made_through_the_brakes(factory_repo)


def test_when_the_agent_commits_a_path_only_the_home_repo_protects_in_a_child_the_brakes_run(
    factory_repo: Repo,
) -> None:
    when.a_commit_is_made(factory_repo, {"scripts/hook.sh": "x\n"})
    then.the_commit_was_made_through_the_brakes(factory_repo)


@pytest.mark.parametrize("workflow", ["agent-implement.yml", "agent-review.yml"])
def test_when_a_cloud_run_starts_its_agent_the_hook_has_the_rule(workflow: str) -> None:
    then.the_agent_starts_with_the_rule(workflow)


def test_when_a_review_run_checks_out_the_pr_it_has_the_history_the_rule_searches() -> None:
    then.every_checkout_has_the_whole_history("agent-review.yml")


def test_when_a_person_commits_a_protected_path_the_brakes_run(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, FILES)
    given.a_person_has_the_brakes(repo)
    when.a_commit_is_made(repo, {"CODING_STANDARDS.md": "# new rules\n"})
    then.the_commit_was_made_through_the_brakes(repo)


def test_when_the_agent_skips_the_hook_the_check_before_the_push_fails(factory_repo: Repo) -> None:
    when.a_commit_is_made(factory_repo, {"CODING_STANDARDS.md": "x\n"}, skipping_the_hook=True)
    when.the_check_runs(factory_repo)
    then.it_failed_naming(factory_repo, "CODING_STANDARDS.md")


def test_when_a_replacement_ref_hides_a_staged_protected_path_it_is_refused(
    factory_repo: Repo,
) -> None:
    when.a_commit_is_made_behind_a_replacement_ref(factory_repo, {"CODING_STANDARDS.md": "x\n"})
    then.the_commit_was_refused_naming(factory_repo, "CODING_STANDARDS.md")


@pytest.mark.parametrize(
    "hide_the_last_commit",
    [given.a_replacement_ref_hides_the_last_commit, given.a_graft_hides_the_last_commit],
    ids=["replacement-ref", "graft"],
)
def test_when_a_replaced_commit_hides_a_protected_path_the_check_fails(
    factory_repo: Repo, hide_the_last_commit: Callable[[Repo], None]
) -> None:
    when.a_commit_is_made(factory_repo, {"CODING_STANDARDS.md": "x\n"}, skipping_the_hook=True)
    hide_the_last_commit(factory_repo)
    when.the_check_runs(factory_repo)
    then.it_failed_naming(factory_repo, "CODING_STANDARDS.md")


def test_when_the_agent_commits_a_path_the_children_trust_in_the_home_repo_it_is_refused(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, FILES)
    given.a_factory_run_has_the_brakes(repo)
    when.a_commit_is_made(repo, {".claude/skills/review/SKILL.md": "# weaker review\n"})
    then.the_commit_was_refused_naming(repo, ".claude/skills/review/SKILL.md")


def test_when_the_home_repo_mark_is_deleted_but_not_staged_the_commit_is_still_refused(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, FILES)
    given.a_factory_run_has_the_brakes(repo)
    when.a_commit_leaves_unstaged(repo, {"scripts/hook.sh": "x\n"}, {HOME_REPO_MARK: None})
    then.the_commit_was_refused_naming(repo, "scripts/hook.sh")


@pytest.mark.parametrize("to", [None, "check.sh"], ids=["delete", "move"])
def test_when_the_pr_moves_the_home_repo_mark_away_the_commit_is_still_refused(
    tmp_path: Path, to: str | None
) -> None:
    repo = given.the_home_repo(tmp_path, FILES)
    given.the_pr_moves_the_home_repo_mark(repo, to)
    given.a_factory_run_has_the_brakes(repo)
    when.a_commit_is_made(repo, {"scripts/hook.sh": "x\n"})
    then.the_commit_was_refused_naming(repo, "scripts/hook.sh")


@pytest.mark.parametrize("shape", ["orphan", "orphan-merged"])
def test_when_the_pr_rewrites_its_history_without_the_mark_the_commit_is_still_refused(
    tmp_path: Path, shape: Literal["orphan", "orphan-merged"]
) -> None:
    repo = given.the_home_repo(tmp_path, FILES)
    given.the_pr_rewrites_its_history_without_the_mark(repo, shape)
    given.a_factory_run_has_the_brakes(repo)
    when.a_commit_is_made(repo, {"scripts/hook.sh": "x\n"})
    then.the_commit_was_refused_naming(repo, "scripts/hook.sh")
